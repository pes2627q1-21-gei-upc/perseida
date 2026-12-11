"""Migration of the moderation state against PostgreSQL for real (TG-81, ADR-0023).

Revision ``a3f1c9d2b845`` adds ``moderation_status`` to ``chat_messages``,
``direct_messages`` and ``posts``, the versioned pending revision to ``posts`` and
the generic ``moderation_queue`` table (no foreign keys, no text).

Every test migrates to the new revision explicitly (never to ``head``), so it fails
with "can't locate revision" until the migration exists. The module leaves the
database at ``head`` and without its own rows.
"""

import asyncio
import os
from collections.abc import Iterator, Sequence

import asyncpg  # type: ignore[import-untyped]
import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory

from alembic import command
from app.infrastructure.persistence.config import DatabaseSettings
from tests.integration.test_alembic import _alembic_config, _fetch

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NEW_REVISION = "a3f1c9d2b845"
# It first hung from 73b992c432d4, then from TG-96 (f1a96c3d2b40), then from the LWW
# migration of TG-66 (f3c6a9d2e481), then from the follows one of
# TG-62 (a7d2f4c8b913), like the report image one of TG-741 (a4d81c6e7f20): two heads,
# so it now follows the last one of develop.
PREVIOUS_HEAD = "a4d81c6e7f20"

# Fixed identifiers of the committed rows (revision before the migration).
SEED_USER_A = "00000000-0000-4000-8000-0000000081a1"
SEED_USER_B = "00000000-0000-4000-8000-0000000081b1"
SEED_EVENT = "00000000-0000-4000-8000-0000000081e1"
SEED_ROOM = "00000000-0000-4000-8000-0000000081f1"
SEED_CONVERSATION = "00000000-0000-4000-8000-0000000081c1"
SEED_CHAT_MESSAGE = "00000000-0000-4000-8000-000000008101"
SEED_DIRECT_MESSAGE = "00000000-0000-4000-8000-000000008102"
SEED_POST = "00000000-0000-4000-8000-000000008103"

# Parents of the rows inserted inside a rolled-back transaction (same ids: the
# committed seed is never present when these run).
PARENTS: tuple[str, ...] = (
    "INSERT INTO users (id, email) VALUES "
    f"('{SEED_USER_A}', 'tg81-a@example.test'), "
    f"('{SEED_USER_B}', 'tg81-b@example.test')",
    "INSERT INTO astronomical_events "
    "(id, source, external_id, title, summary, category, starts_at, ends_at) VALUES "
    f"('{SEED_EVENT}', 'catalog', 'tg81', 't', 's', 'lunar', now(), now())",
    f"INSERT INTO chat_rooms (id, event_id) VALUES ('{SEED_ROOM}', '{SEED_EVENT}')",
    "INSERT INTO direct_conversations (id, user_a_id, user_b_id) VALUES "
    f"('{SEED_CONVERSATION}', '{SEED_USER_A}', '{SEED_USER_B}')",
)

CONTENT_TABLES = ("chat_messages", "direct_messages", "posts")


def _insert(table: str, extra_columns: str = "", extra_values: str = "") -> str:
    """An INSERT of one valid row of ``table`` (extra columns appended)."""
    columns = {
        "chat_messages": "room_id, author_id, text, client_message_id",
        "direct_messages": "conversation_id, sender_id, text, client_message_id",
        "posts": "event_id, user_id, text",
    }[table]
    values = {
        "chat_messages": f"'{SEED_ROOM}', '{SEED_USER_A}', 'hola', gen_random_uuid()",
        "direct_messages": (
            f"'{SEED_CONVERSATION}', '{SEED_USER_A}', 'hola', gen_random_uuid()"
        ),
        "posts": f"'{SEED_EVENT}', '{SEED_USER_A}', 'hola'",
    }[table]
    separator = ", " if extra_columns else ""
    return (
        f"INSERT INTO {table} ({columns}{separator}{extra_columns}) "
        f"VALUES ({values}{separator}{extra_values})"
    )


async def _connect() -> asyncpg.Connection:
    settings = DatabaseSettings()
    return await asyncpg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password,
        database=settings.postgres_db,
    )


async def _attempt_rolled_back(statements: Sequence[str]) -> str | None:
    """Run ``PARENTS`` and ``statements`` in one transaction that is rolled back.

    Returns ``None`` if every statement was accepted, otherwise the class name of
    the database error (``CheckViolationError``, ``UniqueViolationError``...).
    """
    connection = await _connect()
    try:
        transaction = connection.transaction()
        await transaction.start()
        try:
            for statement in (*PARENTS, *statements):
                await connection.execute(statement)
            return None
        except asyncpg.PostgresError as error:
            return type(error).__name__
        finally:
            await transaction.rollback()
    finally:
        await connection.close()


def _attempt(*statements: str) -> str | None:
    return asyncio.run(_attempt_rolled_back(statements))


async def _query_rolled_back(
    statements: Sequence[str], query: str
) -> list[tuple[object, ...]]:
    """Run ``PARENTS`` and ``statements``, return the rows of ``query``, roll back."""
    connection = await _connect()
    try:
        transaction = connection.transaction()
        await transaction.start()
        try:
            for statement in (*PARENTS, *statements):
                await connection.execute(statement)
            return [tuple(row) for row in await connection.fetch(query)]
        finally:
            await transaction.rollback()
    finally:
        await connection.close()


def _query(statements: Sequence[str], query: str) -> list[tuple[object, ...]]:
    return asyncio.run(_query_rolled_back(statements, query))


async def _execute_all(statements: Sequence[str]) -> None:
    connection = await _connect()
    try:
        for statement in statements:
            await connection.execute(statement)
    finally:
        await connection.close()


SEED_ROWS: tuple[str, ...] = (
    *PARENTS,
    "INSERT INTO chat_messages "
    "(id, room_id, author_id, text, client_message_id) VALUES "
    f"('{SEED_CHAT_MESSAGE}', '{SEED_ROOM}', '{SEED_USER_A}', 'xat', "
    "gen_random_uuid())",
    "INSERT INTO direct_messages "
    "(id, conversation_id, sender_id, text, client_message_id) VALUES "
    f"('{SEED_DIRECT_MESSAGE}', '{SEED_CONVERSATION}', '{SEED_USER_A}', 'dm', "
    "gen_random_uuid())",
    "INSERT INTO posts (id, event_id, user_id, text) VALUES "
    f"('{SEED_POST}', '{SEED_EVENT}', '{SEED_USER_A}', 'post')",
)
CLEANUP_ROWS: tuple[str, ...] = (
    f"DELETE FROM chat_messages WHERE id = '{SEED_CHAT_MESSAGE}'",
    f"DELETE FROM direct_messages WHERE id = '{SEED_DIRECT_MESSAGE}'",
    f"DELETE FROM posts WHERE id = '{SEED_POST}'",
    f"DELETE FROM chat_rooms WHERE id = '{SEED_ROOM}'",
    f"DELETE FROM direct_conversations WHERE id = '{SEED_CONVERSATION}'",
    f"DELETE FROM astronomical_events WHERE id = '{SEED_EVENT}'",
    f"DELETE FROM users WHERE id IN ('{SEED_USER_A}', '{SEED_USER_B}')",
)


@pytest.fixture(autouse=True)
def _restore_head_and_clean() -> Iterator[None]:
    """Leave the database at head and without the committed seed rows."""
    yield
    asyncio.run(_execute_all(CLEANUP_ROWS))
    command.upgrade(_alembic_config(), "head")


def _upgraded() -> Config:
    config = _alembic_config()
    command.upgrade(config, NEW_REVISION)
    return config


def _seeded_before_the_migration() -> Config:
    """Downgrade to the previous head and commit one row of each content table."""
    config = _alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, PREVIOUS_HEAD)
    asyncio.run(_execute_all(CLEANUP_ROWS))
    asyncio.run(_execute_all(SEED_ROWS))
    return config


COLUMNS = """
    SELECT column_name::text, data_type, character_maximum_length, is_nullable,
           column_default
    FROM information_schema.columns
    WHERE table_name = '{table}' AND column_name IN ({names})
    ORDER BY column_name"""
SEED_STATE = f"""
    SELECT 'chat_messages', moderation_status, NULL::int, NULL::text
      FROM chat_messages WHERE id = '{SEED_CHAT_MESSAGE}'
    UNION ALL
    SELECT 'direct_messages', moderation_status, NULL::int, NULL::text
      FROM direct_messages WHERE id = '{SEED_DIRECT_MESSAGE}'
    UNION ALL
    SELECT 'posts', moderation_status, version, pending_revision_text
      FROM posts WHERE id = '{SEED_POST}'
    ORDER BY 1"""
SEED_TEXTS = f"""
    SELECT (SELECT text FROM chat_messages WHERE id = '{SEED_CHAT_MESSAGE}'),
           (SELECT text FROM direct_messages WHERE id = '{SEED_DIRECT_MESSAGE}'),
           (SELECT text FROM posts WHERE id = '{SEED_POST}')"""
CHECKS = """
    SELECT k.conname::text, pg_get_constraintdef(k.oid)
    FROM pg_constraint k
    WHERE k.conrelid = 'public.{table}'::regclass AND k.contype = 'c'
    ORDER BY 1"""
QUEUE_COLUMNS = """
    SELECT column_name::text, data_type, character_maximum_length, is_nullable,
           column_default, is_identity, identity_generation
    FROM information_schema.columns
    WHERE table_name = 'moderation_queue'
    ORDER BY column_name"""
QUEUE_INSERT = (
    "INSERT INTO moderation_queue (content_type, content_id{columns}) "
    "VALUES ('{content_type}', '{content_id}'{values})"
)
CONTENT_A = "00000000-0000-4000-8000-0000000081aa"
CONTENT_B = "00000000-0000-4000-8000-0000000081bb"


def _queue(
    content_type: str = "post",
    content_id: str = CONTENT_A,
    **fields: object,
) -> str:
    """An INSERT into ``moderation_queue`` with the given extra columns."""
    columns = "".join(f", {name}" for name in fields)
    values = "".join(f", {value}" for value in fields.values())
    return QUEUE_INSERT.format(
        content_type=content_type,
        content_id=content_id,
        columns=columns,
        values=values,
    )


# --- history -----------------------------------------------------


def test_tg81_c8_the_revision_follows_the_previous_head_in_a_linear_history() -> None:
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision(NEW_REVISION)

    assert migration is not None
    assert migration.down_revision == PREVIOUS_HEAD
    # Later migrations (TG-68 event stories) hang from it: the history stays linear.
    heads = script.get_heads()
    assert len(heads) == 1
    assert NEW_REVISION in {
        rev.revision for rev in script.walk_revisions(base="base", head=heads[0])
    }


# --- existing rows -----------------------------------------------


def test_tg81_c8_existing_rows_become_approved_with_version_1_and_no_revision() -> None:
    # TG-81 criteri 8: el contingut existent queda aprovat
    _seeded_before_the_migration()
    command.upgrade(_alembic_config(), NEW_REVISION)

    assert asyncio.run(_fetch(SEED_STATE)) == [
        ("chat_messages", "approved", None, None),
        ("direct_messages", "approved", None, None),
        ("posts", "approved", 1, None),
    ]


def test_tg81_c8_upgrade_downgrade_upgrade_keeps_the_existing_rows() -> None:
    config = _seeded_before_the_migration()
    texts = asyncio.run(_fetch(SEED_TEXTS))
    assert texts == [("xat", "dm", "post")]

    command.upgrade(config, NEW_REVISION)
    command.downgrade(config, PREVIOUS_HEAD)
    assert asyncio.run(_fetch(SEED_TEXTS)) == texts

    command.upgrade(config, NEW_REVISION)
    assert asyncio.run(_fetch(SEED_TEXTS)) == texts
    assert [row[1] for row in asyncio.run(_fetch(SEED_STATE))] == ["approved"] * 3


# --- defaults and columns of the content tables ------------------


@pytest.mark.parametrize("table", CONTENT_TABLES)
def test_tg81_c1_a_new_row_without_status_is_pending(table: str) -> None:
    # TG-81: el default definitiu a BD és pending (el existent queda approved)
    _upgraded()

    rows = _query([_insert(table)], f"SELECT moderation_status FROM {table}")

    assert rows == [("pending",)]


def test_tg81_c1_a_new_post_has_version_1_and_no_revision() -> None:
    _upgraded()

    rows = _query(
        [_insert("posts")],
        "SELECT version, pending_revision_text, pending_revision_status FROM posts",
    )

    assert rows == [(1, None, None)]


@pytest.mark.parametrize("table", CONTENT_TABLES)
def test_tg81_c1_moderation_status_is_a_not_null_varchar_16(table: str) -> None:
    _upgraded()

    rows = asyncio.run(_fetch(COLUMNS.format(table=table, names="'moderation_status'")))

    assert [row[:4] for row in rows] == [
        ("moderation_status", "character varying", 16, "NO")
    ]
    assert rows[0][4] == "'pending'::character varying"


def test_tg81_c2_posts_gain_version_and_the_pending_revision_columns() -> None:
    _upgraded()

    rows = asyncio.run(
        _fetch(
            COLUMNS.format(
                table="posts",
                names="'version', 'pending_revision_text', 'pending_revision_status'",
            )
        )
    )

    assert [row[:4] for row in rows] == [
        ("pending_revision_status", "character varying", 16, "YES"),
        ("pending_revision_text", "character varying", 1000, "YES"),
        ("version", "integer", None, "NO"),
    ]
    assert [row[4] for row in rows] == [None, None, "1"]


@pytest.mark.parametrize("table", CONTENT_TABLES)
def test_tg81_c1_the_status_check_is_named_with_the_ck_convention(table: str) -> None:
    # ADR-0023: closed values are VARCHAR + a CHECK named ck_<table>_...
    _upgraded()

    checks = asyncio.run(_fetch(CHECKS.format(table=table)))

    status_checks = [
        name for name, definition in checks if "moderation_status" in str(definition)
    ]
    assert status_checks
    assert all(str(name).startswith(f"ck_{table}_") for name in status_checks)


# --- CHECK of moderation_status ----------------------------------


@pytest.mark.parametrize("table", CONTENT_TABLES)
@pytest.mark.parametrize("status", ["pending", "approved", "in_review"])
def test_tg81_c1_the_status_check_accepts_the_three_states(
    table: str, status: str
) -> None:
    _upgraded()

    assert _attempt(_insert(table, "moderation_status", f"'{status}'")) is None


@pytest.mark.parametrize("table", CONTENT_TABLES)
# ``rejected`` arrives with the next revision (TG-812): see
# test_moderation_review_migration.py.
@pytest.mark.parametrize("status", ["", "APPROVED", "hidden"])
def test_tg81_c1_the_status_check_rejects_an_invalid_state(
    table: str, status: str
) -> None:
    _upgraded()

    outcome = _attempt(_insert(table, "moderation_status", f"'{status}'"))

    assert outcome == "CheckViolationError"


@pytest.mark.parametrize("table", CONTENT_TABLES)
def test_tg81_c1_the_status_is_not_nullable(table: str) -> None:
    _upgraded()

    outcome = _attempt(_insert(table, "moderation_status", "NULL"))

    assert outcome == "NotNullViolationError"


# --- CHECKs of posts: version and pending revision ---------------


def test_tg81_c2_post_version_must_be_at_least_1() -> None:
    _upgraded()

    assert _attempt(_insert("posts", "version", "1")) is None
    assert _attempt(_insert("posts", "version", "7")) is None
    assert _attempt(_insert("posts", "version", "0")) == "CheckViolationError"
    assert _attempt(_insert("posts", "version", "-1")) == "CheckViolationError"


@pytest.mark.parametrize("status", ["pending", "in_review"])
def test_tg81_c2_an_approved_post_accepts_a_complete_revision(status: str) -> None:
    _upgraded()

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            f"'approved', 'text nou', '{status}'",
        )
    )

    assert outcome is None


def test_tg81_c2_a_revision_needs_both_its_text_and_its_status() -> None:
    _upgraded()
    columns = "moderation_status, pending_revision_text, pending_revision_status"

    only_text = _insert("posts", columns, "'approved', 'text nou', NULL")
    only_status = _insert("posts", columns, "'approved', NULL, 'pending'")

    assert _attempt(only_text) == "CheckViolationError"
    assert _attempt(only_status) == "CheckViolationError"


# ``rejected`` arrives with the next revision (TG-812).
@pytest.mark.parametrize("status", ["approved", ""])
def test_tg81_c2_the_revision_status_is_pending_or_in_review(status: str) -> None:
    _upgraded()

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            f"'approved', 'text nou', '{status}'",
        )
    )

    assert outcome == "CheckViolationError"


@pytest.mark.parametrize("post_status", ["pending", "in_review"])
@pytest.mark.parametrize("revision_status", ["pending", "in_review"])
def test_tg81_c2_a_revision_needs_an_approved_post(
    post_status: str, revision_status: str
) -> None:
    _upgraded()

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            f"'{post_status}', 'text nou', '{revision_status}'",
        )
    )

    assert outcome == "CheckViolationError"


def test_tg81_c2_the_revision_text_has_the_length_of_the_post_text() -> None:
    _upgraded()
    columns = "moderation_status, pending_revision_text, pending_revision_status"

    def with_text(length: int) -> str:
        return _insert(
            "posts", columns, f"'approved', repeat('x', {length}), 'pending'"
        )

    assert _attempt(with_text(1)) is None
    assert _attempt(with_text(1000)) is None
    assert _attempt(with_text(0)) == "CheckViolationError"
    assert _attempt(with_text(1001)) in {
        "CheckViolationError",
        "StringDataRightTruncationError",
    }


# --- moderation_queue --------------------------------------------


def test_tg81_c3_the_queue_has_the_expected_columns_and_no_text() -> None:
    _upgraded()

    rows = asyncio.run(_fetch(QUEUE_COLUMNS))

    assert [(row[0], row[1], row[2], row[3]) for row in rows] == [
        ("attempts", "integer", None, "NO"),
        ("content_id", "uuid", None, "NO"),
        ("content_type", "character varying", 32, "NO"),
        ("created_at", "timestamp with time zone", None, "NO"),
        ("id", "bigint", None, "NO"),
        ("next_attempt_at", "timestamp with time zone", None, "NO"),
        ("version", "integer", None, "NO"),
    ]
    defaults = {row[0]: row[4] for row in rows}
    assert defaults["attempts"] == "0"
    assert defaults["version"] == "1"
    assert defaults["next_attempt_at"] == "now()"
    assert defaults["created_at"] == "now()"
    assert defaults["content_id"] is None
    assert defaults["content_type"] is None


def test_tg81_c3_the_queue_id_is_a_generated_always_identity_and_the_primary_key() -> (
    None
):
    _upgraded()

    rows = asyncio.run(_fetch(QUEUE_COLUMNS))
    keys = asyncio.run(
        _fetch(
            "SELECT contype::text, pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE conrelid = 'public.moderation_queue'::regclass "
            "AND contype IN ('p', 'f', 'u') ORDER BY 1"
        )
    )

    identity = {row[0]: (row[5], row[6]) for row in rows}
    assert identity["id"] == ("YES", "ALWAYS")
    assert ("p", "PRIMARY KEY (id)") in keys


def test_tg81_c3_the_id_grows_in_insertion_order_without_being_given() -> None:
    _upgraded()

    rows = _query(
        [
            _queue(content_id=CONTENT_B),
            _queue(content_id=CONTENT_A),
            _queue(content_type="chat_message"),
        ],
        "SELECT content_type, content_id::text FROM moderation_queue ORDER BY id",
    )

    assert rows == [
        ("post", CONTENT_B),
        ("post", CONTENT_A),
        ("chat_message", CONTENT_A),
    ]


def test_tg81_c3_the_id_cannot_be_chosen_by_the_caller() -> None:
    _upgraded()

    outcome = _attempt(_queue(id=1))

    assert outcome == "GeneratedAlwaysError"


def test_tg81_c3_the_queue_rejects_the_same_content_and_version_twice() -> None:
    _upgraded()

    outcome = _attempt(_queue(), _queue())

    assert outcome == "UniqueViolationError"


def test_tg81_c3_the_queue_admits_another_version_type_or_content() -> None:
    _upgraded()

    assert _attempt(_queue(), _queue(version=2)) is None
    assert _attempt(_queue(), _queue(content_type="chat_message")) is None
    assert _attempt(_queue(), _queue(content_id=CONTENT_B)) is None


def test_tg81_c3_the_unique_key_covers_type_content_and_version() -> None:
    _upgraded()

    keys = asyncio.run(
        _fetch(
            "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE conrelid = 'public.moderation_queue'::regclass AND contype = 'u'"
        )
    )

    assert keys == [("UNIQUE (content_type, content_id, version)",)]


@pytest.mark.parametrize("content_type", ["chat_message", "direct_message", "post"])
def test_tg81_c3_the_queue_accepts_the_three_content_types(content_type: str) -> None:
    _upgraded()

    assert _attempt(_queue(content_type=content_type)) is None


@pytest.mark.parametrize("content_type", ["image", "", "Post", "posts"])
def test_tg81_c3_the_queue_rejects_an_invalid_content_type(content_type: str) -> None:
    _upgraded()

    assert _attempt(_queue(content_type=content_type)) == "CheckViolationError"


def test_tg81_c3_the_queue_version_must_be_at_least_1() -> None:
    _upgraded()

    assert _attempt(_queue(version=1)) is None
    assert _attempt(_queue(version=0)) == "CheckViolationError"


def test_tg81_c3_the_queue_attempts_cannot_be_negative() -> None:
    _upgraded()

    assert _attempt(_queue(attempts=0)) is None
    assert _attempt(_queue(attempts=3)) is None
    assert _attempt(_queue(attempts=-1)) == "CheckViolationError"


def test_tg81_c3_the_queue_has_no_foreign_keys() -> None:
    # Generic queue (also for the images of #68): content_id points at no table.
    _upgraded()

    foreign_keys = asyncio.run(
        _fetch(
            "SELECT conname::text FROM pg_constraint "
            "WHERE conrelid = 'public.moderation_queue'::regclass AND contype = 'f'"
        )
    )

    assert foreign_keys == []
    assert _attempt(_queue(content_id="00000000-0000-4000-8000-00000000dead")) is None


def test_tg81_c3_the_queue_defaults_attempts_version_and_timestamps() -> None:
    _upgraded()

    rows = _query(
        [_queue()],
        "SELECT attempts, version, next_attempt_at <= now(), created_at <= now(), "
        "next_attempt_at > now() - interval '1 minute', "
        "created_at > now() - interval '1 minute' FROM moderation_queue",
    )

    assert rows == [(0, 1, True, True, True, True)]


def test_tg81_c3_the_queue_is_served_by_its_primary_key_without_extra_indexes() -> None:
    _upgraded()

    indexes = asyncio.run(
        _fetch(
            "SELECT indexname::text FROM pg_indexes "
            "WHERE schemaname = 'public' AND tablename = 'moderation_queue' "
            "AND indexname LIKE 'ix\\_moderation\\_queue\\_%'"
        )
    )

    # claim_next orders by id: the primary key serves it; an index that starts with
    # next_attempt_at would not return the rows in that order.
    assert indexes == []


# --- downgrade ---------------------------------------------------


def test_tg81_c8_the_downgrade_removes_the_columns_checks_and_the_queue() -> None:
    config = _upgraded()
    command.downgrade(config, PREVIOUS_HEAD)

    removed_columns = asyncio.run(
        _fetch(
            "SELECT table_name::text, column_name::text "
            "FROM information_schema.columns "
            "WHERE column_name IN ('moderation_status', 'version', "
            "'pending_revision_text', 'pending_revision_status') "
            "AND table_name IN ('chat_messages', 'direct_messages', 'posts')"
        )
    )
    queue = asyncio.run(_fetch("SELECT to_regclass('public.moderation_queue')"))
    moderation_checks = asyncio.run(
        _fetch(
            "SELECT conname::text FROM pg_constraint "
            "WHERE contype = 'c' AND (pg_get_constraintdef(oid) LIKE "
            "'%moderation_status%' OR pg_get_constraintdef(oid) LIKE "
            "'%pending_revision%')"
        )
    )

    assert removed_columns == []
    assert queue == [(None,)]
    assert moderation_checks == []


def test_tg81_c8_the_downgrade_leaves_the_previous_columns_untouched() -> None:
    config = _upgraded()
    command.downgrade(config, PREVIOUS_HEAD)

    rows = asyncio.run(
        _fetch(
            "SELECT column_name::text FROM information_schema.columns "
            "WHERE table_name = 'posts' ORDER BY ordinal_position"
        )
    )

    assert [row[0] for row in rows] == [
        "id",
        "event_id",
        "user_id",
        "text",
        "created_at",
        "edited_at",
        "hidden_at",
        "image_path",
        "updated_at",
        "client_id",
    ]
