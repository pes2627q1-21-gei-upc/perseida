"""Migration of TG-66 (tasca 787): ``posts.updated_at`` is filled from the rows
stored before it, ``COALESCE(edited_at, created_at)``, and is NOT NULL.

``test_alembic.py`` already does upgrade -> downgrade -> upgrade of every revision;
this checks only the backfill. It downgrades the database of the worker.
"""

import asyncio
import os
import uuid
from pathlib import Path

import asyncpg  # type: ignore[import-untyped]
import pytest
from alembic.config import Config

from alembic import command
from app.infrastructure.persistence.config import DatabaseSettings

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

# The head before TG-66: the migration of TG-66 comes right after it.
BEFORE_TG66 = "e5a2c8f1b7d3"
PREFIX = "tg66-migration"


def _config() -> Config:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    return config


async def _run(query: str, *args: object) -> list[tuple[object, ...]]:
    settings = DatabaseSettings()
    connection = await asyncpg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password,
        database=settings.postgres_db,
    )
    try:
        return [tuple(row) for row in await connection.fetch(query, *args)]
    finally:
        await connection.close()


def _seed() -> tuple[uuid.UUID, uuid.UUID]:
    """Store an edited and a never edited post with the schema before TG-66."""
    user_id, event_id = uuid.uuid4(), uuid.uuid4()
    edited, plain = uuid.uuid4(), uuid.uuid4()
    asyncio.run(
        _run(
            "INSERT INTO users (id, email) VALUES ($1, $2)",
            user_id,
            f"{PREFIX}-{user_id}@example.test",
        )
    )
    asyncio.run(
        _run(
            "INSERT INTO astronomical_events"
            " (id, source, external_id, title, summary, category, starts_at, ends_at)"
            " VALUES ($1, 'catalog', $2, 'Perseides', 'Pluja', 'meteor_shower',"
            " '2026-08-12T20:00:00Z', '2026-08-13T04:00:00Z')",
            event_id,
            f"{PREFIX}-{event_id}",
        )
    )
    asyncio.run(
        _run(
            "INSERT INTO posts (id, event_id, user_id, text, created_at, edited_at)"
            " VALUES ($1, $3, $4, 'Editat', '2026-08-12T21:00:00Z',"
            " '2026-08-12T22:30:00Z'),"
            " ($2, $3, $4, 'Original', '2026-08-12T21:15:00Z', NULL)",
            edited,
            plain,
            event_id,
            user_id,
        )
    )
    return edited, plain


def _cleanup() -> None:
    asyncio.run(
        _run("DELETE FROM astronomical_events WHERE external_id LIKE $1", f"{PREFIX}-%")
    )
    asyncio.run(
        _run(
            "DELETE FROM user_identities WHERE user_id IN"
            " (SELECT id FROM users WHERE email LIKE $1)",
            f"{PREFIX}-%",
        )
    )
    asyncio.run(_run("DELETE FROM users WHERE email LIKE $1", f"{PREFIX}-%"))


def test_tg66_the_migration_fills_posts_updated_at_and_undoes_it() -> None:
    config = _config()
    command.upgrade(config, "head")
    command.downgrade(config, BEFORE_TG66)
    try:
        edited, plain = _seed()

        command.upgrade(config, "head")

        rows = {
            row[0]: row[1]
            for row in asyncio.run(
                _run(
                    "SELECT id, updated_at = COALESCE(edited_at, created_at)"
                    " FROM posts WHERE id = ANY($1::uuid[])",
                    [edited, plain],
                )
            )
        }
        assert rows == {edited: True, plain: True}
        assert asyncio.run(
            _run(
                "SELECT is_nullable FROM information_schema.columns"
                " WHERE table_name = 'posts' AND column_name = 'updated_at'"
            )
        ) == [("NO",)]

        command.downgrade(config, BEFORE_TG66)
        assert (
            asyncio.run(
                _run(
                    "SELECT column_name FROM information_schema.columns"
                    " WHERE table_name IN ('posts', 'outings')"
                    " AND column_name IN ('updated_at', 'client_id')"
                    " AND NOT (table_name = 'outings' AND column_name = 'updated_at')"
                )
            )
            == []
        )
    finally:
        command.upgrade(config, "head")
        _cleanup()
