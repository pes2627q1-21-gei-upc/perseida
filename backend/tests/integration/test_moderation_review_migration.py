"""Migration of the human review of moderation against PostgreSQL (TG-812, cycle C).

The revision after ``fb3bfbf37a59`` lets the content tables and the pending revision
of a post be ``rejected`` and adds ``moderation_review``: one row per content
version that a moderator has to decide (no foreign key to the content, like
``moderation_queue``; only ``resolved_by`` points at ``users``). The content that is
already ``in_review`` when it runs enters the table with no category.

Every test migrates to the new revision explicitly (never to ``head``), so it fails
with "can't locate revision" until the migration exists. The module leaves the
database at ``head`` and without its own rows.
"""

import asyncio
import os
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory

from alembic import command
from tests.integration.test_alembic import _alembic_config, _fetch
from tests.integration.test_moderation_state_migration import (
    CLEANUP_ROWS,
    CONTENT_TABLES,
    PARENTS,
    SEED_CONVERSATION,
    SEED_EVENT,
    SEED_ROOM,
    SEED_USER_A,
    _attempt,
    _execute_all,
    _insert,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NEW_REVISION = "c5e8a1f3d927"
PREVIOUS_HEAD = "fb3bfbf37a59"

CONTENT_TYPES = ("chat_message", "direct_message", "post")
CONTENT_A = "00000000-0000-4000-8000-0000000812aa"
CONTENT_B = "00000000-0000-4000-8000-0000000812bb"
MODERATOR = "00000000-0000-4000-8000-0000000812cc"

# Content committed before the migration, to see what the backfill does.
CHAT_IN_REVIEW = "00000000-0000-4000-8000-000000081201"
DIRECT_IN_REVIEW = "00000000-0000-4000-8000-000000081202"
POST_IN_REVIEW = "00000000-0000-4000-8000-000000081203"
REVISION_IN_REVIEW = "00000000-0000-4000-8000-000000081204"
CHAT_PENDING = "00000000-0000-4000-8000-000000081205"
DIRECT_APPROVED = "00000000-0000-4000-8000-000000081206"
POST_PENDING = "00000000-0000-4000-8000-000000081207"
REVISION_PENDING = "00000000-0000-4000-8000-000000081208"
CHAT_SENT_AT = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
DIRECT_SENT_AT = datetime(2026, 12, 2, 11, 0, tzinfo=UTC)
POST_CREATED_AT = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)
REVISION_CREATED_AT = datetime(2026, 12, 4, 13, 0, tzinfo=UTC)


def _chat(message_id: str, status: str, sent_at: datetime) -> str:
    return (
        "INSERT INTO chat_messages (id, room_id, author_id, text, client_message_id,"
        f" sent_at, moderation_status) VALUES ('{message_id}', '{SEED_ROOM}',"
        f" '{SEED_USER_A}', 'xat', gen_random_uuid(), '{sent_at.isoformat()}',"
        f" '{status}')"
    )


def _direct(message_id: str, status: str, sent_at: datetime) -> str:
    return (
        "INSERT INTO direct_messages (id, conversation_id, sender_id, text,"
        f" client_message_id, sent_at, moderation_status) VALUES ('{message_id}',"
        f" '{SEED_CONVERSATION}', '{SEED_USER_A}', 'dm', gen_random_uuid(),"
        f" '{sent_at.isoformat()}', '{status}')"
    )


def _post(
    post_id: str,
    status: str,
    version: int,
    created_at: datetime,
    revision_status: str | None = None,
) -> str:
    revision_text = "NULL" if revision_status is None else "'text nou'"
    revision = "NULL" if revision_status is None else f"'{revision_status}'"
    return (
        "INSERT INTO posts (id, event_id, user_id, text, created_at,"
        " moderation_status, version, pending_revision_text,"
        f" pending_revision_status) VALUES ('{post_id}', '{SEED_EVENT}',"
        f" '{SEED_USER_A}', 'post', '{created_at.isoformat()}', '{status}',"
        f" {version}, {revision_text}, {revision})"
    )


BACKFILL_SEED: tuple[str, ...] = (
    *PARENTS,
    _chat(CHAT_IN_REVIEW, "in_review", CHAT_SENT_AT),
    _direct(DIRECT_IN_REVIEW, "in_review", DIRECT_SENT_AT),
    _post(POST_IN_REVIEW, "in_review", 3, POST_CREATED_AT),
    _post(REVISION_IN_REVIEW, "approved", 2, REVISION_CREATED_AT, "in_review"),
    # Nothing to review: not in review, or only waiting for the worker.
    _chat(CHAT_PENDING, "pending", CHAT_SENT_AT),
    _direct(DIRECT_APPROVED, "approved", DIRECT_SENT_AT),
    _post(POST_PENDING, "pending", 1, POST_CREATED_AT),
    _post(REVISION_PENDING, "approved", 2, REVISION_CREATED_AT, "pending"),
)
SEEDED_IDS = ", ".join(
    f"'{content_id}'"
    for content_id in (
        CHAT_IN_REVIEW,
        DIRECT_IN_REVIEW,
        POST_IN_REVIEW,
        REVISION_IN_REVIEW,
        CHAT_PENDING,
        DIRECT_APPROVED,
        POST_PENDING,
        REVISION_PENDING,
    )
)
BACKFILL_CLEANUP: tuple[str, ...] = (
    # The review has no FK to the content: its rows go by hand (when it exists).
    "DO $$ BEGIN IF to_regclass('public.moderation_review') IS NOT NULL THEN"
    f" DELETE FROM moderation_review WHERE content_id IN ({SEEDED_IDS});"
    " END IF; END $$",
    f"DELETE FROM chat_messages WHERE room_id = '{SEED_ROOM}'",
    f"DELETE FROM direct_messages WHERE conversation_id = '{SEED_CONVERSATION}'",
    f"DELETE FROM posts WHERE event_id = '{SEED_EVENT}'",
    *CLEANUP_ROWS,
)
REVIEW_ROWS = f"""
    SELECT content_type, content_id::text, version, category, flagged_at, decision,
           resolved_by, resolved_at
    FROM moderation_review WHERE content_id IN ({SEEDED_IDS})
    ORDER BY content_type, content_id"""
REVIEW_COLUMNS = """
    SELECT column_name::text, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'moderation_review'
    ORDER BY column_name"""
REVIEW_CONSTRAINTS = """
    SELECT contype::text, pg_get_constraintdef(oid)
    FROM pg_constraint
    WHERE conrelid = 'public.moderation_review'::regclass AND contype IN ('{types}')
    ORDER BY 2"""
REVIEW_INSERT = (
    "INSERT INTO moderation_review (content_type, content_id, version, flagged_at"
    "{columns}) VALUES ('{content_type}', '{content_id}', {version}, now(){values})"
)


def _review(
    content_type: str = "post",
    content_id: str = CONTENT_A,
    version: int = 1,
    **fields: object,
) -> str:
    """An INSERT into ``moderation_review`` with the given extra columns."""
    return REVIEW_INSERT.format(
        content_type=content_type,
        content_id=content_id,
        version=version,
        columns="".join(f", {name}" for name in fields),
        values="".join(f", {value}" for value in fields.values()),
    )


@pytest.fixture(autouse=True)
def _restore_head_and_clean() -> Iterator[None]:
    """Leave the database at head and without the committed seed rows."""
    yield
    asyncio.run(_execute_all(BACKFILL_CLEANUP))
    command.upgrade(_alembic_config(), "head")


def _upgraded() -> Config:
    config = _alembic_config()
    command.upgrade(config, NEW_REVISION)
    return config


def _seeded_before_the_migration() -> Config:
    """Downgrade to the previous head and commit content in every state."""
    config = _alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, PREVIOUS_HEAD)
    asyncio.run(_execute_all(BACKFILL_CLEANUP))
    asyncio.run(_execute_all(BACKFILL_SEED))
    return config


EXPECTED_BACKFILL = [
    ("chat_message", CHAT_IN_REVIEW, 1, None, CHAT_SENT_AT, None, None, None),
    ("direct_message", DIRECT_IN_REVIEW, 1, None, DIRECT_SENT_AT, None, None, None),
    ("post", POST_IN_REVIEW, 3, None, POST_CREATED_AT, None, None, None),
    ("post", REVISION_IN_REVIEW, 2, None, REVISION_CREATED_AT, None, None, None),
]


# --- history -----------------------------------------------------


def test_tg812_c_the_review_revision_is_the_single_head_after_the_state_one() -> None:
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision(NEW_REVISION)

    assert migration is not None
    assert migration.down_revision == PREVIOUS_HEAD
    # One head; later migrations (the minigame messages of TG-97) go after this one.
    [head] = script.get_heads()
    assert NEW_REVISION in {r.revision for r in script.iterate_revisions(head, "base")}


# --- rejected in the content tables ------------------------------


@pytest.mark.parametrize("table", CONTENT_TABLES)
@pytest.mark.parametrize("status", ["pending", "approved", "in_review", "rejected"])
def test_tg812_c_the_status_check_accepts_rejected_too(table: str, status: str) -> None:
    _upgraded()

    assert _attempt(_insert(table, "moderation_status", f"'{status}'")) is None


@pytest.mark.parametrize("table", CONTENT_TABLES)
@pytest.mark.parametrize("status", ["", "REJECTED", "hidden"])
def test_tg812_c_the_status_check_still_rejects_an_invalid_state(
    table: str, status: str
) -> None:
    _upgraded()

    outcome = _attempt(_insert(table, "moderation_status", f"'{status}'"))

    assert outcome == "CheckViolationError"


@pytest.mark.parametrize("status", ["pending", "in_review", "rejected"])
def test_tg812_c_an_approved_post_accepts_a_rejected_revision(status: str) -> None:
    _upgraded()

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            f"'approved', 'text nou', '{status}'",
        )
    )

    assert outcome is None


@pytest.mark.parametrize("status", ["approved", ""])
def test_tg812_c_the_revision_status_still_rejects_approved_and_empty(
    status: str,
) -> None:
    _upgraded()

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            f"'approved', 'text nou', '{status}'",
        )
    )

    assert outcome == "CheckViolationError"


def test_tg812_c_a_rejected_revision_still_needs_an_approved_post() -> None:
    _upgraded()

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            "'rejected', 'text nou', 'rejected'",
        )
    )

    assert outcome == "CheckViolationError"


# --- moderation_review: columns and keys -------------------------


def test_tg812_c_the_review_table_has_the_expected_columns() -> None:
    _upgraded()

    rows = asyncio.run(_fetch(REVIEW_COLUMNS))

    assert rows == [
        ("category", "character varying", "YES"),
        ("content_id", "uuid", "NO"),
        ("content_type", "character varying", "NO"),
        ("decision", "character varying", "YES"),
        ("flagged_at", "timestamp with time zone", "NO"),
        ("id", "bigint", "NO"),
        ("resolved_at", "timestamp with time zone", "YES"),
        ("resolved_by", "uuid", "YES"),
        ("version", "integer", "NO"),
    ]


def test_tg812_c_the_review_keys_are_the_id_the_version_and_only_the_moderator() -> (
    None
):
    _upgraded()

    keys = asyncio.run(_fetch(REVIEW_CONSTRAINTS.format(types="p', 'u', 'f")))

    # No FK to the content (generic, like moderation_queue).
    assert keys == [
        ("f", "FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL"),
        ("p", "PRIMARY KEY (id)"),
        ("u", "UNIQUE (content_type, content_id, version)"),
    ]


def test_tg812_c_the_review_rejects_the_same_content_and_version_twice() -> None:
    _upgraded()

    assert _attempt(_review(), _review()) == "UniqueViolationError"
    assert _attempt(_review(), _review(version=2)) is None
    assert _attempt(_review(), _review(content_type="chat_message")) is None
    assert _attempt(_review(), _review(content_id=CONTENT_B)) is None


@pytest.mark.parametrize("content_type", CONTENT_TYPES)
def test_tg812_c_the_review_accepts_the_three_content_types(content_type: str) -> None:
    _upgraded()

    assert _attempt(_review(content_type=content_type)) is None


@pytest.mark.parametrize("content_type", ["image", "", "Post", "posts"])
def test_tg812_c_the_review_rejects_an_invalid_content_type(content_type: str) -> None:
    _upgraded()

    assert _attempt(_review(content_type=content_type)) == "CheckViolationError"


@pytest.mark.parametrize(
    ("decision", "resolved_at"),
    [("NULL", "NULL"), ("'approve'", "now()"), ("'reject'", "now()")],
)
def test_tg812_c_the_decision_is_approve_reject_or_none(
    decision: str, resolved_at: str
) -> None:
    _upgraded()

    assert _attempt(_review(decision=decision, resolved_at=resolved_at)) is None


@pytest.mark.parametrize("decision", ["'approved'", "'rejected'", "''", "'APPROVE'"])
def test_tg812_c_the_decision_rejects_any_other_value(decision: str) -> None:
    _upgraded()

    assert (
        _attempt(_review(decision=decision, resolved_at="now()"))
        == "CheckViolationError"
    )


# --- moderation_review: decision and version checks (cycle D) ---

REVIEW_CHECKS = """
    SELECT conname::text, pg_get_constraintdef(oid)
    FROM pg_constraint
    WHERE conrelid = 'public.moderation_review'::regclass AND contype = 'c'
      AND conname IN ('ck_moderation_review_decision_pair',
                      'ck_moderation_review_version')
    ORDER BY 1"""


def test_tg812_d_the_review_checks_the_decision_pair_and_the_version() -> None:
    # The names follow the convention ck_<table>_<name>, like moderation_queue.
    _upgraded()

    checks = asyncio.run(_fetch(REVIEW_CHECKS))

    assert checks == [
        (
            "ck_moderation_review_decision_pair",
            "CHECK (((decision IS NULL) = (resolved_at IS NULL)))",
        ),
        ("ck_moderation_review_version", "CHECK ((version >= 1))"),
    ]


@pytest.mark.parametrize(
    ("decision", "resolved_at"),
    [("'approve'", "NULL"), ("'reject'", "NULL"), ("NULL", "now()")],
)
def test_tg812_d_a_decision_and_its_date_go_together(
    decision: str, resolved_at: str
) -> None:
    # A review is open (neither) or resolved (both), never half of it.
    _upgraded()

    outcome = _attempt(_review(decision=decision, resolved_at=resolved_at))

    assert outcome == "CheckViolationError"


@pytest.mark.parametrize("version", [0, -1])
def test_tg812_d_the_review_version_starts_at_one(version: int) -> None:
    _upgraded()

    assert _attempt(_review(version=version)) == "CheckViolationError"


def test_tg812_c_the_review_id_is_generated_and_the_category_is_optional() -> None:
    _upgraded()

    assert _attempt(_review()) is None
    assert _attempt(_review(category="'categoria-sintetica'")) is None


def test_tg812_c_deleting_the_moderator_keeps_the_review_without_her() -> None:
    _upgraded()

    outcome = _attempt(
        f"INSERT INTO users (id, email) VALUES ('{MODERATOR}', 'tg812@example.test')",
        _review(
            decision="'approve'",
            resolved_by=f"'{MODERATOR}'",
            resolved_at="now()",
        ),
        f"DELETE FROM users WHERE id = '{MODERATOR}'",
        "DO $$ BEGIN IF (SELECT resolved_by FROM moderation_review) IS NOT NULL"
        " THEN RAISE EXCEPTION 'resolved_by kept'; END IF; END $$",
    )

    assert outcome is None


def test_tg812_c_the_moderator_must_exist() -> None:
    _upgraded()

    outcome = _attempt(_review(resolved_by=f"'{CONTENT_B}'"))

    assert outcome == "ForeignKeyViolationError"


def test_tg812_c_the_open_reviews_have_a_partial_index_by_flagged_at_and_id() -> None:
    _upgraded()

    indexes = asyncio.run(
        _fetch(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'"
            " AND tablename = 'moderation_review' AND indexdef LIKE '% WHERE %'"
        )
    )

    assert len(indexes) == 1
    assert str(indexes[0][0]).endswith(
        "USING btree (flagged_at, id) WHERE (decision IS NULL)"
    )


# --- backfill ----------------------------------------------------


def test_tg812_c_the_content_already_in_review_enters_the_review_without_category() -> (
    None
):
    # TG-812: what was already in review is left for a moderator to decide; the
    # version of a revision is the current version of its post.
    _seeded_before_the_migration()
    command.upgrade(_alembic_config(), NEW_REVISION)

    assert asyncio.run(_fetch(REVIEW_ROWS)) == EXPECTED_BACKFILL


# --- upgrade, downgrade, upgrade ---------------------------------


def test_tg812_c_upgrade_downgrade_upgrade_is_clean() -> None:
    config = _seeded_before_the_migration()

    command.upgrade(config, NEW_REVISION)
    command.downgrade(config, PREVIOUS_HEAD)
    table = asyncio.run(_fetch("SELECT to_regclass('public.moderation_review')"))
    command.upgrade(config, NEW_REVISION)

    assert table == [(None,)]
    assert asyncio.run(_fetch(REVIEW_ROWS)) == EXPECTED_BACKFILL


@pytest.mark.parametrize("table", CONTENT_TABLES)
def test_tg812_c_after_the_downgrade_rejected_is_refused_again(table: str) -> None:
    config = _upgraded()
    command.downgrade(config, PREVIOUS_HEAD)

    outcome = _attempt(_insert(table, "moderation_status", "'rejected'"))

    assert outcome == "CheckViolationError"


def test_tg812_c_after_the_downgrade_a_rejected_revision_is_refused_again() -> None:
    config = _upgraded()
    command.downgrade(config, PREVIOUS_HEAD)

    outcome = _attempt(
        _insert(
            "posts",
            "moderation_status, pending_revision_text, pending_revision_status",
            "'approved', 'text nou', 'rejected'",
        )
    )

    assert outcome == "CheckViolationError"


UNREJECTED_STATE = f"""
    SELECT 'chat_messages', moderation_status, NULL::text
      FROM chat_messages WHERE id = '{CHAT_IN_REVIEW}'
    UNION ALL
    SELECT 'direct_messages', moderation_status, NULL::text
      FROM direct_messages WHERE id = '{DIRECT_IN_REVIEW}'
    UNION ALL
    SELECT 'posts', moderation_status, pending_revision_status
      FROM posts WHERE id IN ('{POST_IN_REVIEW}', '{REVISION_IN_REVIEW}')
    ORDER BY 1, 2"""
REJECT = {
    "chat_messages": (
        "UPDATE chat_messages SET moderation_status = 'rejected'"
        f" WHERE id = '{CHAT_IN_REVIEW}'"
    ),
    "direct_messages": (
        "UPDATE direct_messages SET moderation_status = 'rejected'"
        f" WHERE id = '{DIRECT_IN_REVIEW}'"
    ),
    "posts": (
        f"UPDATE posts SET moderation_status = 'rejected' WHERE id = '{POST_IN_REVIEW}'"
    ),
    "revision": (
        "UPDATE posts SET pending_revision_status = 'rejected'"
        f" WHERE id = '{REVISION_IN_REVIEW}'"
    ),
}
# Everything that was in review before the upgrade, as the seed left it.
IN_REVIEW_AGAIN = [
    ("chat_messages", "in_review", None),
    ("direct_messages", "in_review", None),
    ("posts", "approved", "in_review"),
    ("posts", "in_review", None),
]


@pytest.mark.parametrize("rejected", list(REJECT))
def test_tg812_c_the_downgrade_turns_a_rejected_content_back_into_in_review(
    rejected: str,
) -> None:
    # TG-812: still hidden in the previous schema, never published nor removed.
    config = _seeded_before_the_migration()
    command.upgrade(config, NEW_REVISION)
    asyncio.run(_execute_all([REJECT[rejected]]))

    command.downgrade(config, PREVIOUS_HEAD)

    assert asyncio.run(_fetch(UNREJECTED_STATE)) == IN_REVIEW_AGAIN
