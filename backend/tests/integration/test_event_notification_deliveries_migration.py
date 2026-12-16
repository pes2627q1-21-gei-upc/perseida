"""Migration of ``event_notification_deliveries`` against PostgreSQL for real
(TG-75, tasca #772): keys, cascades, CHECKs and upgrade -> downgrade -> upgrade
(ADR-0025)."""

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

TABLE = "event_notification_deliveries"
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
CREATED_AT = f"""
    SELECT data_type, is_nullable, column_default FROM information_schema.columns
    WHERE table_name = '{TABLE}' AND column_name = 'created_at'"""

USER = "0198a000-0000-7000-8000-000000007501"
EVENT = "0198a000-0000-7000-8000-000000007502"
INSERT_USER = f"INSERT INTO users (id, email) VALUES ('{USER}', 'tg75@example.test')"
INSERT_EVENT = (
    "INSERT INTO astronomical_events (id, source, external_id, title, summary,"
    f" category, starts_at, ends_at) VALUES ('{EVENT}', 'catalog', 'tg75-migration',"
    " 'Event', 'Summary', 'lunar', now(), now())"
)


def _insert(lead_time: str, status: str) -> str:
    return (
        f"INSERT INTO {TABLE} (user_id, event_id, lead_time, status)"
        f" VALUES ('{USER}', '{EVENT}', '{lead_time}', '{status}') RETURNING id"
    )


def _clean() -> None:
    asyncio.run(_fetch(f"DELETE FROM users WHERE id = '{USER}' RETURNING id"))
    asyncio.run(
        _fetch(f"DELETE FROM astronomical_events WHERE id = '{EVENT}' RETURNING id")
    )


def test_tg75_keys_are_unique_per_user_event_and_lead_time_and_cascade() -> None:
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(KEYS)) == [
        ("f", ["event_id"], "astronomical_events", "c"),
        ("f", ["user_id"], "users", "c"),
        ("p", ["id"], None, None),
        ("u", ["user_id", "event_id", "lead_time"], None, None),
    ]


def test_tg75_created_at_is_a_timestamptz_with_a_server_default_now() -> None:
    # ADR-0023
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(CREATED_AT)) == [
        ("timestamp with time zone", "NO", "now()")
    ]


def test_tg75_lead_time_and_status_only_accept_their_closed_values() -> None:
    command.upgrade(_alembic_config(), "head")
    asyncio.run(_fetch(INSERT_USER + " RETURNING id"))
    asyncio.run(_fetch(INSERT_EVENT + " RETURNING id"))
    try:
        for lead_time, status in (("2d", "sent"), ("1d", "pending")):
            with pytest.raises(asyncpg.CheckViolationError):
                asyncio.run(_fetch(_insert(lead_time, status)))
        for lead_time in ("1h", "1d", "7d"):
            for status in ("sent", "skipped", "failed"):
                asyncio.run(_fetch(_insert(lead_time, status)))
                asyncio.run(
                    _fetch(f"DELETE FROM {TABLE} WHERE user_id = '{USER}' RETURNING id")
                )
        asyncio.run(_fetch(_insert("1d", "sent")))
        with pytest.raises(asyncpg.UniqueViolationError):
            asyncio.run(_fetch(_insert("1d", "skipped")))
    finally:
        _clean()


def test_tg75_the_migration_undoes_and_redoes_the_table() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        command.downgrade(config, _revision_before(TABLE))

        assert asyncio.run(_fetch(f"SELECT to_regclass('public.{TABLE}')")) == [(None,)]
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_fetch(f"SELECT to_regclass('public.{TABLE}')")) == [(TABLE,)]
