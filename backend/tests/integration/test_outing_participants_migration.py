"""Migration of ``outing_participants`` against PostgreSQL for real (TG-668, PR 3):
keys, cascades, backfill of the authors of the outings that already exist, and
upgrade -> downgrade -> upgrade (ADR-0025)."""

import asyncio
import os

import pytest

from alembic import command
from tests.integration.test_alembic import _alembic_config, _fetch, _revision_before

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

KEYS = """
    SELECT k.contype::text,
           (SELECT array_agg(a.attname::text ORDER BY u.ord)
              FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a
                ON a.attrelid = k.conrelid AND a.attnum = u.attnum),
           CASE WHEN k.contype = 'f' THEN k.confrelid::regclass::text END,
           CASE WHEN k.contype = 'f' THEN k.confdeltype::text END
    FROM pg_constraint k
    WHERE k.conrelid = 'public.outing_participants'::regclass
      AND k.contype IN ('f', 'p')
    ORDER BY 1, 2"""
JOINED_AT = """
    SELECT data_type, is_nullable, column_default FROM information_schema.columns
    WHERE table_name = 'outing_participants' AND column_name = 'joined_at'"""

USER = "0198a000-0000-7000-8000-000000066801"
OUTING = "0198a000-0000-7000-8000-000000066802"


def test_tg668_the_primary_key_is_outing_and_user_and_both_cascade() -> None:
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(KEYS)) == [
        ("f", ["outing_id"], "outings", "c"),
        ("f", ["user_id"], "users", "c"),
        ("p", ["outing_id", "user_id"], None, None),
    ]


def test_tg668_joined_at_is_a_timestamptz_with_a_server_default_now() -> None:
    # ADR-0023
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(JOINED_AT)) == [
        ("timestamp with time zone", "NO", "now()")
    ]


def test_tg668_the_migration_undoes_and_redoes_the_table() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        command.downgrade(config, _revision_before("outing_participants"))

        assert asyncio.run(
            _fetch("SELECT to_regclass('public.outing_participants')")
        ) == [(None,)]
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_fetch("SELECT to_regclass('public.outing_participants')")) == [
        ("outing_participants",)
    ]


def test_tg668_the_author_of_an_existing_outing_becomes_a_participant() -> None:
    # Backfill: outings created before the migration have their author as the
    # only participant, with the creation time as ``joined_at``.
    config = _alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, _revision_before("outing_participants"))
    try:
        for statement in (
            f"INSERT INTO users (id, email) VALUES ('{USER}', 'tg668@example.test')"
            " RETURNING id",
            "INSERT INTO outings (id, author_id, title, description, starts_at,"
            " ends_at, latitude, longitude, created_at) VALUES"
            f" ('{OUTING}', '{USER}', 'Abans', '', now() + interval '1 day',"
            " now() + interval '2 days', 42.0, 0.7,"
            " timestamptz '2026-01-01 10:00+00') RETURNING id",
        ):
            asyncio.run(_fetch(statement))

        command.upgrade(config, "head")

        rows = asyncio.run(
            _fetch(
                "SELECT user_id::text, joined_at = timestamptz '2026-01-01 10:00+00'"
                f" FROM outing_participants WHERE outing_id = '{OUTING}'"
            )
        )
        assert rows == [(USER, True)]
    finally:
        command.upgrade(config, "head")
        asyncio.run(_fetch(f"DELETE FROM outings WHERE id = '{OUTING}' RETURNING id"))
        asyncio.run(_fetch(f"DELETE FROM users WHERE id = '{USER}' RETURNING id"))
