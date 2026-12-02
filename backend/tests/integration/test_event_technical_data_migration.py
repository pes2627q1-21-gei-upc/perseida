"""Migration of ``astronomical_events.technical_data`` against PostgreSQL for
real (TG-55, criterion 2): the JSONB column, and upgrade -> downgrade -> upgrade
(ADR-0025)."""

import asyncio
import os
from pathlib import Path

import pytest
from alembic.script import ScriptDirectory

from alembic import command
from tests.integration.test_alembic import _alembic_config, _fetch

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

COLUMN = """
    SELECT format_type(a.atttypid, a.atttypmod), a.attnotnull,
           pg_get_expr(d.adbin, d.adrelid)
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.astronomical_events'::regclass
      AND a.attname = 'technical_data' AND NOT a.attisdropped"""
ROW = "SELECT technical_data::text FROM astronomical_events WHERE external_id = 'tg55'"
INSERT = """
    INSERT INTO astronomical_events
        (source, external_id, title, summary, category, starts_at, ends_at)
    VALUES ('catalog', 'tg55', 'Title', 'Summary', 'lunar',
            '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')
    RETURNING 1"""


def _revision_before_technical_data() -> str:
    """The revision just before the one that adds ``technical_data``."""
    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        source = Path(str(revision.module.__file__)).read_text(encoding="utf-8")
        if "technical_data" in source:
            return str(revision.down_revision)
    raise AssertionError("no migration adds technical_data")


def test_tg55_c2_technical_data_is_a_nullable_jsonb_without_default() -> None:
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(COLUMN)) == [("jsonb", False, None)]


def test_tg55_c2_the_migration_undoes_and_redoes_the_column() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        command.downgrade(config, _revision_before_technical_data())

        assert asyncio.run(_fetch(COLUMN)) == []
    finally:
        command.upgrade(config, "head")

    assert asyncio.run(_fetch(COLUMN)) == [("jsonb", False, None)]


def test_tg55_c2_events_that_already_exist_keep_a_null_technical_data() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, _revision_before_technical_data())
    try:
        asyncio.run(_fetch("DELETE FROM astronomical_events RETURNING 1"))
        asyncio.run(_fetch(INSERT))

        command.upgrade(config, "head")

        assert asyncio.run(_fetch(ROW)) == [(None,)]
    finally:
        asyncio.run(_fetch("DELETE FROM astronomical_events RETURNING 1"))
        command.upgrade(config, "head")
