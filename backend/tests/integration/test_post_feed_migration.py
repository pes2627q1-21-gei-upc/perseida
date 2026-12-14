"""Migration of TG-859: upgrade, standalone post + likes/comments, downgrade, upgrade.

Verifies that downgrading from ``f8b4e2a1c9d3`` to ``d9a1c3e5f7b2`` drops
``post_likes`` and ``post_comments``, removes standalone posts (``event_id IS NULL``)
while preserving event posts, and restores ``posts.event_id`` to ``NOT NULL``.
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

NEW_REVISION = "f8b4e2a1c9d3"
PREVIOUS_HEAD = "d9a1c3e5f7b2"
PREFIX = "tg859-migration"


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
    """Insert user, event, standalone post, event post, like, and comment."""
    user_id, event_id = uuid.uuid4(), uuid.uuid4()
    standalone_post_id, event_post_id = uuid.uuid4(), uuid.uuid4()
    comment_id = uuid.uuid4()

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
            "INSERT INTO posts (id, event_id, user_id, text, created_at, updated_at)"
            " VALUES"
            " ($1, NULL, $4, 'Post del feed general', '2026-12-14T20:00:00Z',"
            " '2026-12-14T20:00:00Z'),"
            " ($2, $3, $4, 'Post amb esdeveniment', '2026-12-14T20:05:00Z',"
            " '2026-12-14T20:05:00Z')",
            standalone_post_id,
            event_post_id,
            event_id,
            user_id,
        )
    )
    asyncio.run(
        _run(
            "INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2)",
            event_post_id,
            user_id,
        )
    )
    asyncio.run(
        _run(
            "INSERT INTO post_comments (id, post_id, user_id, text)"
            " VALUES ($1, $2, $3, 'Comentari de prova')",
            comment_id,
            event_post_id,
            user_id,
        )
    )
    return standalone_post_id, event_post_id


def _cleanup() -> None:
    asyncio.run(
        _run(
            "DELETE FROM posts WHERE user_id IN"
            " (SELECT id FROM users WHERE email LIKE $1)",
            f"{PREFIX}-%",
        )
    )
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


def test_tg859_migration_upgrade_downgrade_and_reupgrade() -> None:
    """TG-859: downgrade drops standalone posts, new tables, and restores NOT NULL."""
    config = _config()
    command.upgrade(config, NEW_REVISION)
    try:
        standalone_post_id, event_post_id = _seed()

        command.downgrade(config, PREVIOUS_HEAD)

        remaining_posts = asyncio.run(
            _run(
                "SELECT id FROM posts WHERE id = ANY($1::uuid[])",
                [standalone_post_id, event_post_id],
            )
        )
        assert remaining_posts == [(event_post_id,)]

        dropped_tables = asyncio.run(
            _run(
                "SELECT table_name FROM information_schema.tables"
                " WHERE table_schema = 'public'"
                " AND table_name IN ('post_likes', 'post_comments')"
            )
        )
        assert dropped_tables == []

        nullable = asyncio.run(
            _run(
                "SELECT is_nullable FROM information_schema.columns"
                " WHERE table_name = 'posts' AND column_name = 'event_id'"
            )
        )
        assert nullable == [("NO",)]
    finally:
        command.upgrade(config, "head")
        _cleanup()
