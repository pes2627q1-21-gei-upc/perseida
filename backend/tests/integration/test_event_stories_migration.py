"""Migration of ``event_stories`` against PostgreSQL for real (TG-68, TG-837):
keys, cascades, the status CHECK, the indexes and upgrade -> downgrade -> upgrade
(ADR-0023, ADR-0025)."""

import asyncio
import os

import asyncpg  # type: ignore[import-untyped]
import pytest

from alembic import command
from tests.integration.test_alembic import _alembic_config, _fetch, _revision_before

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

TABLE = "event_stories"
COLUMNS = f"""
    SELECT a.attname::text, format_type(a.atttypid, a.atttypmod), a.attnotnull,
           pg_get_expr(d.adbin, d.adrelid)
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.{TABLE}'::regclass
      AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY 1"""
KEYS = f"""
    SELECT k.contype::text,
           (SELECT array_agg(a.attname::text ORDER BY u.ord)
              FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a
                ON a.attrelid = k.conrelid AND a.attnum = u.attnum),
           CASE WHEN k.contype = 'f' THEN k.confrelid::regclass::text END,
           CASE WHEN k.contype = 'f' THEN k.confdeltype::text END
    FROM pg_constraint k
    WHERE k.conrelid = 'public.{TABLE}'::regclass
      AND k.contype IN ('f', 'p', 'u')
    ORDER BY 1, 2"""
CHECKS = f"""
    SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k
    WHERE k.conrelid = 'public.{TABLE}'::regclass AND k.contype = 'c'"""
# Columns of every index of the table but the primary key, in index order.
INDEX_COLUMNS = f"""
    SELECT (SELECT array_agg(a.attname::text ORDER BY u.ord)
              FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a
                ON a.attrelid = i.indrelid AND a.attnum = u.attnum)
    FROM pg_index i
    WHERE i.indrelid = 'public.{TABLE}'::regclass AND NOT i.indisprimary
    ORDER BY 1"""
EXISTS = f"SELECT to_regclass('public.{TABLE}')"

USER = "0198a000-0000-7000-8000-000000083701"
EVENT = "0198a000-0000-7000-8000-000000083702"
INSERT_USER = (
    f"INSERT INTO users (id, email) VALUES ('{USER}', 'tg837@example.test')"
    " RETURNING id"
)
INSERT_EVENT = (
    "INSERT INTO astronomical_events (id, source, external_id, title, summary,"
    f" category, starts_at, ends_at) VALUES ('{EVENT}', 'catalog', 'tg837-migration',"
    " 'Event', 'Summary', 'lunar', now(), now()) RETURNING id"
)


def _insert(status: str) -> str:
    return (
        f"INSERT INTO {TABLE} (event_id, user_id, image_path, expires_at, status)"
        f" VALUES ('{EVENT}', '{USER}', 'stories/x.jpg',"
        f" now() + interval '24 hours', '{status}') RETURNING id"
    )


def _clean() -> None:
    asyncio.run(_fetch(f"DELETE FROM users WHERE id = '{USER}' RETURNING id"))
    asyncio.run(
        _fetch(f"DELETE FROM astronomical_events WHERE id = '{EVENT}' RETURNING id")
    )


def test_tg68_the_columns_follow_the_data_model_conventions() -> None:
    # ADR-0023: uuidv7() id, timestamptz with now() for created_at, all not null.
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(COLUMNS)) == [
        ("created_at", "timestamp with time zone", True, "now()"),
        ("event_id", "uuid", True, None),
        ("expires_at", "timestamp with time zone", True, None),
        ("id", "uuid", True, "uuidv7()"),
        ("image_path", "character varying(255)", True, None),
        ("status", "character varying", True, None),
        ("user_id", "uuid", True, None),
    ]


def test_tg68_the_story_belongs_to_an_event_and_a_user_and_both_cascade() -> None:
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(KEYS)) == [
        ("f", ["event_id"], "astronomical_events", "c"),
        ("f", ["user_id"], "users", "c"),
        ("p", ["id"], None, None),
    ]


def test_tg68_the_indexes_serve_the_event_list_the_purge_and_the_user() -> None:
    command.upgrade(_alembic_config(), "head")

    # The index on expires_at alone serves the purge (it has no event).
    assert asyncio.run(_fetch(INDEX_COLUMNS)) == [
        (["event_id", "expires_at"],),
        (["expires_at"],),
        (["user_id"],),
    ]


def test_tg68_the_status_check_only_accepts_the_three_known_states() -> None:
    command.upgrade(_alembic_config(), "head")
    asyncio.run(_fetch(INSERT_USER))
    asyncio.run(_fetch(INSERT_EVENT))
    try:
        for status in ("pending", "approved", "in_review"):
            asyncio.run(_fetch(_insert(status)))
        for status in ("rejected", "APPROVED", ""):
            with pytest.raises(asyncpg.CheckViolationError):
                asyncio.run(_fetch(_insert(status)))

        assert asyncio.run(
            _fetch(f"SELECT count(*) FROM {TABLE} WHERE user_id = '{USER}'")
        ) == [(3,)]
    finally:
        _clean()


def test_tg68_the_migration_undoes_and_redoes_the_table() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        assert len(asyncio.run(_fetch(CHECKS))) == 1

        command.downgrade(config, _revision_before(TABLE))

        assert asyncio.run(_fetch(EXISTS)) == [(None,)]
        assert (
            asyncio.run(
                _fetch(
                    f"SELECT indexname FROM pg_indexes WHERE indexname LIKE '%{TABLE}%'"
                )
            )
            == []
        )
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_fetch(EXISTS)) == [(TABLE,)]
    assert len(asyncio.run(_fetch(CHECKS))) == 1
    assert len(asyncio.run(_fetch(INDEX_COLUMNS))) == 3
