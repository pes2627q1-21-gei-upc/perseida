"""Migration of ``content_reports`` against PostgreSQL for real (TG-80, ADR-0024):
columns, keys, cascade, the CHECK of the closed values and the queue index.

Criteri 4 of the US (a report is stored as pending) rests on this table.
"""

import asyncio
import os
import uuid

import asyncpg  # type: ignore[import-untyped]
import pytest

from alembic import command
from tests.integration.test_alembic import _alembic_config, _fetch, _revision_before

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

COLUMNS = """
    SELECT column_name, data_type, character_maximum_length, is_nullable,
           column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'content_reports'
    ORDER BY column_name"""
# Foreign keys (with their ON DELETE action) and unique keys of the table.
KEYS = """
    SELECT k.contype::text,
           (SELECT array_agg(a.attname::text ORDER BY u.ord)
              FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a
                ON a.attrelid = k.conrelid AND a.attnum = u.attnum),
           CASE WHEN k.contype = 'f' THEN k.confrelid::regclass::text END,
           CASE WHEN k.contype = 'f' THEN k.confdeltype::text END
    FROM pg_constraint k
    WHERE k.conrelid = 'public.content_reports'::regclass
      AND k.contype IN ('f', 'u')
    ORDER BY 1, 2"""
INDEXES = """
    SELECT indexdef FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'content_reports'"""

USER = uuid.UUID("0198a000-0000-7000-8000-000000008001")
CONTENT = uuid.UUID("0198a000-0000-7000-8000-000000008002")


def _insert(**changes: str) -> str:
    """An INSERT of a valid report with some columns changed (constants only)."""
    values = {
        "reporter_id": f"'{USER}'",
        "content_type": "'post'",
        "content_id": f"'{CONTENT}'",
        "reason": "'spam'",
        "status": "'pending'",
        "content_excerpt": "'Hola'",
    } | changes
    return (
        f"INSERT INTO content_reports ({', '.join(values)})"
        f" VALUES ({', '.join(values.values())}) RETURNING id"
    )


async def _cleanup() -> None:
    await _fetch(f"DELETE FROM users WHERE id = '{USER}' RETURNING id")


async def _with_user(*statements: str) -> None:
    await _fetch(
        f"INSERT INTO users (id, email) VALUES ('{USER}',"
        " 'tg80-migration@example.test') RETURNING id"
    )
    try:
        for statement in statements:
            await _fetch(statement)
    finally:
        await _cleanup()


def test_tg80_c1_the_table_has_the_columns_of_a_report() -> None:
    command.upgrade(_alembic_config(), "head")

    columns = {row[0]: row[1:] for row in asyncio.run(_fetch(COLUMNS))}

    assert set(columns) == {
        "id",
        "reporter_id",
        "content_type",
        "content_id",
        "reason",
        "details",
        "content_excerpt",
        "content_image_path",
        "status",
        "created_at",
    }
    assert columns["id"] == ("uuid", None, "NO", "uuidv7()")
    assert columns["reporter_id"] == ("uuid", None, "NO", None)
    assert columns["content_id"] == ("uuid", None, "NO", None)
    # The details and the excerpt are cut at 500 characters (ADR-0023: text + length).
    assert columns["details"] == ("character varying", 500, "YES", None)
    assert columns["content_excerpt"] == ("character varying", 500, "NO", None)
    # TG-741: same size as posts.image_path; reports of content without image keep NULL.
    assert columns["content_image_path"] == ("character varying", 255, "YES", None)
    for name in ("content_type", "reason", "status"):
        assert columns[name][0] == "character varying"
        assert columns[name][2] == "NO"
    # ADR-0023: timestamps are timestamptz with server_default now().
    assert columns["created_at"] == ("timestamp with time zone", None, "NO", "now()")


def test_tg80_c2_one_report_per_reporter_and_content_and_a_polymorphic_content() -> (
    None
):
    command.upgrade(_alembic_config(), "head")

    # The content is of several tables: no foreign key on content_id.
    assert asyncio.run(_fetch(KEYS)) == [
        ("f", ["reporter_id"], "users", "c"),
        ("u", ["reporter_id", "content_type", "content_id"], None, None),
    ]


def test_tg80_c3_the_queue_index_is_by_status_then_oldest_first() -> None:
    command.upgrade(_alembic_config(), "head")

    definitions = [str(row[0]) for row in asyncio.run(_fetch(INDEXES))]

    assert any("(status, created_at, id)" in item for item in definitions)


def test_tg80_c4_a_value_outside_the_closed_sets_is_rejected() -> None:
    command.upgrade(_alembic_config(), "head")

    for column, value in (
        ("status", "'resolved'"),
        ("content_type", "'event'"),
        ("reason", "'boring'"),
    ):
        with pytest.raises(asyncpg.exceptions.CheckViolationError):
            asyncio.run(_with_user(_insert(**{column: value})))


def test_tg80_c5_every_value_of_the_enums_is_accepted() -> None:
    command.upgrade(_alembic_config(), "head")
    statements = [
        *(_insert(status=f"'{status}'") for status in ("pending", "reviewed")),
        *(
            _insert(content_type=f"'{kind}'")
            for kind in ("chat_message", "direct_message", "outing", "post")
        ),
    ]

    # One at a time: the same reporter and content would violate the UNIQUE.
    for statement in statements:
        asyncio.run(_with_user(statement))


def test_tg80_c6_the_same_reporter_cannot_report_the_same_content_twice() -> None:
    command.upgrade(_alembic_config(), "head")

    with pytest.raises(asyncpg.exceptions.UniqueViolationError):
        asyncio.run(_with_user(_insert(), _insert(reason="'other'")))


def test_tg80_c7_deleting_the_reporter_deletes_the_reports() -> None:
    command.upgrade(_alembic_config(), "head")

    async def scenario() -> list[tuple[object, ...]]:
        await _fetch(
            f"INSERT INTO users (id, email) VALUES ('{USER}',"
            " 'tg80-migration@example.test') RETURNING id"
        )
        try:
            await _fetch(_insert())
            await _fetch(f"DELETE FROM users WHERE id = '{USER}' RETURNING id")
            return await _fetch(
                f"SELECT id FROM content_reports WHERE reporter_id = '{USER}'"
            )
        finally:
            await _cleanup()

    assert asyncio.run(scenario()) == []


def test_tg80_c8_the_migration_creates_the_table_and_undoes_it() -> None:
    # upgrade -> downgrade -> upgrade (ADR-0025: the CD rollback needs it).
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        command.downgrade(config, _revision_before("content_reports"))

        assert asyncio.run(_fetch("SELECT to_regclass('public.content_reports')")) == [
            (None,)
        ]
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_fetch("SELECT to_regclass('public.content_reports')")) != [
        (None,)
    ]
    assert asyncio.run(_fetch(KEYS)) == [
        ("f", ["reporter_id"], "users", "c"),
        ("u", ["reporter_id", "content_type", "content_id"], None, None),
    ]
