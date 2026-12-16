"""TG-361: the E2E seed can reset its data repeatedly."""

import os
from datetime import date

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.infrastructure.e2e.seed import seed_data

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires its host",
)


async def test_tg361_seed_is_idempotent_and_creates_required_fixtures(
    e2e_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "e2e")
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    day = date(2030, 1, 2)
    await seed_data(e2e_engine, day)
    async with e2e_engine.begin() as conn:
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
    await seed_data(e2e_engine, day)
    async with e2e_engine.connect() as conn:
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
        assert (
            await conn.scalar(
                text("SELECT media_url FROM apod WHERE apod_date = :day"), {"day": day}
            )
            == "https://127.0.0.1/e2e-apod.jpg"
        )
        assert (
            await conn.scalar(
                text(
                    "SELECT latitude IS NOT NULL AND longitude IS NOT NULL "
                    "FROM astronomical_events WHERE external_id = 'e2e-event'"
                )
            )
            is True
        )
