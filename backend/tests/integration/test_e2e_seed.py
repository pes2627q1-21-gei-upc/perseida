"""TG-361: the E2E seed can reset its data repeatedly."""

import os
from collections.abc import AsyncIterator
from datetime import date

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.e2e.seed import seed_data
from app.infrastructure.persistence.config import DatabaseSettings

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires its host",
)


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        await engine.dispose()


async def test_tg361_seed_is_idempotent_and_creates_required_fixtures(
    engine: AsyncEngine,
) -> None:
    day = date(2030, 1, 2)
    await seed_data(engine, day)
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO users (email) VALUES ('user@example.test')")
        )
        await conn.execute(
            text(
                "INSERT INTO event_subscriptions (user_id, event_id) "
                "SELECT users.id, astronomical_events.id "
                "FROM users, astronomical_events"
            )
        )
    await seed_data(engine, day)
    async with engine.connect() as conn:
        assert await conn.scalar(text("SELECT count(*) FROM event_subscriptions")) == 0
        assert (
            await conn.scalar(
                text(
                    "SELECT count(*) FROM astronomical_events "
                    "WHERE external_id = 'e2e-event'"
                )
            )
            == 1
        )
        assert await conn.scalar(text("SELECT count(*) FROM chat_rooms")) == 1
        assert (
            await conn.scalar(
                text("SELECT count(*) FROM quiz_days WHERE quiz_date = :day"),
                {"day": day},
            )
            == 1
        )
        assert (
            await conn.scalar(
                text("SELECT count(*) FROM apod WHERE apod_date = :day"), {"day": day}
            )
            == 1
        )
        assert await conn.scalar(
            text("SELECT media_url FROM apod WHERE apod_date = :day"), {"day": day}
        ) == "https://127.0.0.1/e2e-apod.jpg"
