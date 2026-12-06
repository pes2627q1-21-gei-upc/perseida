"""Reset an isolated E2E database and seed deterministic application fixtures.

This module is destructive by design. The CLI refuses to run unless all E2E
settings point at the explicitly named database and dedicated Redis index.
"""

import asyncio
import re
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.infrastructure.auth.e2e_router import E2ESettings
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.persistence.config import DatabaseSettings

EVENT_ID = UUID("00000000-0000-7000-8000-000000000361")
ROOM_ID = UUID("00000000-0000-7000-8000-000000000362")


async def seed_data(engine: AsyncEngine, day: date) -> None:
    """Reset only a named E2E database on an allowed host."""
    settings = E2ESettings()
    database_name = engine.url.database or ""
    if not (
        settings.e2e_login_enabled
        and settings.app_env == "e2e"
        and engine.url.host in {"db", "127.0.0.1", "localhost", "::1"}
        and (
            database_name == "perseida_e2e"
            or re.fullmatch(r"perseida_e2e_[0-9a-f]{32}", database_name) is not None
        )
    ):
        raise RuntimeError("E2E seed requires an isolated E2E database")
    starts = datetime.combine(day + timedelta(days=1), time(12), UTC)
    async with engine.begin() as conn:
        await conn.execute(
            text("TRUNCATE users, astronomical_events, apod, quiz_days CASCADE")
        )
        await conn.execute(
            text(
                "INSERT INTO astronomical_events "
                "(id, source, external_id, title, summary, category, "
                "starts_at, ends_at, latitude, longitude) "
                "VALUES (:id, 'catalog', 'e2e-event', 'E2E meteor shower', "
                "'Deterministic E2E fixture', 'meteor_shower', :starts, :ends, "
                "41.39, 2.17)"
            ),
            {"id": EVENT_ID, "starts": starts, "ends": starts + timedelta(hours=3)},
        )
        await conn.execute(
            text("INSERT INTO chat_rooms (id, event_id) VALUES (:id, :event_id)"),
            {"id": ROOM_ID, "event_id": EVENT_ID},
        )
        result = await conn.execute(
            text(
                "INSERT INTO quiz_days (quiz_date, question_id) "
                "SELECT :day, id FROM quiz_questions ORDER BY position "
                "LIMIT 1 RETURNING question_id"
            ),
            {"day": day},
        )
        if result.scalar_one_or_none() is None:
            raise RuntimeError("The quiz question bank must be migrated before seeding")
        await conn.execute(
            text(
                "INSERT INTO apod (apod_date, title, explanation, "
                "media_type, media_url) "
                "VALUES (:day, 'E2E astronomy picture', 'Synthetic E2E fixture', "
                "'image', 'https://127.0.0.1/e2e-apod.jpg')"
            ),
            {"day": day},
        )


async def main() -> None:
    e2e = E2ESettings()
    database = DatabaseSettings()
    redis_settings = RedisSettings()
    if not (
        e2e.e2e_login_enabled
        and e2e.app_env == "e2e"
        and database.postgres_db == "perseida_e2e"
        and redis_settings.redis_db == 15
        and database.postgres_host in {"db", "127.0.0.1", "localhost", "::1"}
        and redis_settings.redis_host in {"cache", "127.0.0.1", "localhost", "::1"}
    ):
        raise RuntimeError(
            "E2E seed requires E2E mode, local services, perseida_e2e and Redis DB 15"
        )
    engine = create_async_engine(database.database_url)
    redis = Redis.from_url(redis_settings.redis_url, decode_responses=True)
    try:
        await seed_data(engine, datetime.now(UTC).date())
        await redis.flushdb()
    finally:
        await redis.aclose()
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
