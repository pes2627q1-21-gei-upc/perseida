"""Who gets the picture of the day and which days were sent (TG-878), against
PostgreSQL. Every test runs in a transaction that is rolled back."""

import os
import uuid
from collections.abc import AsyncIterator
from datetime import date
from pathlib import Path

import pytest
from alembic.config import Config
from app.infrastructure.notifications.daily_image import (
    SqlDailyImageAudience,
    SqlDailyImageLog,
)
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.shared.language import Language
from app.infrastructure.persistence.config import DatabaseSettings

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture
async def connection() -> AsyncIterator[AsyncConnection]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
def factory(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=connection,
        class_=AsyncSession,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


async def _user(
    connection: AsyncConnection,
    *,
    language: str = "ca",
    status: str = "active",
    deleted: bool = False,
    devices: int = 1,
    daily_image: bool | None = None,
) -> uuid.UUID:
    result = await connection.execute(
        text(
            "INSERT INTO users (email, preferred_language, status, deleted_at)"
            " VALUES (:email, :language, :status,"
            " CASE WHEN :deleted THEN now() END) RETURNING id"
        ),
        {
            "email": f"{uuid.uuid4().hex}@example.test",
            "language": language,
            "status": status,
            "deleted": deleted,
        },
    )
    user_id: uuid.UUID = result.scalar_one()
    for _ in range(devices):
        await connection.execute(
            text(
                "INSERT INTO device_registrations (user_id, token, platform)"
                " VALUES (:user, :token, 'android')"
            ),
            {"user": user_id, "token": f"token-{uuid.uuid4().hex}"},
        )
    if daily_image is not None:
        await connection.execute(
            text(
                "INSERT INTO notification_preferences"
                " (user_id, categories, lead_times, daily_image)"
                " VALUES (:user, '{}', '{}', :daily_image)"
            ),
            {"user": user_id, "daily_image": daily_image},
        )
    return user_id


async def test_tg878_the_audience_is_who_has_a_device_and_did_not_turn_it_off(
    connection: AsyncConnection, factory: async_sessionmaker[AsyncSession]
) -> None:
    never_saved = await _user(connection, language="en")
    on = await _user(connection, daily_image=True, devices=2)
    off = await _user(connection, daily_image=False)
    no_device = await _user(connection, devices=0)
    suspended = await _user(connection, status="suspended")
    deleted = await _user(connection, deleted=True)
    mine = {never_saved, on, off, no_device, suspended, deleted}

    found = [
        r
        for r in await SqlDailyImageAudience(factory).recipients()
        if r.user_id in mine
    ]

    assert sorted((r.user_id, r.language) for r in found) == sorted(
        [(never_saved, Language.EN), (on, Language.CA)]
    )


async def test_tg878_a_day_is_claimed_only_once(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    log = SqlDailyImageLog(factory)
    day = date(1999, 1, 2)

    assert await log.was_sent(day) is False
    assert await log.claim(day) is True
    assert await log.claim(day) is False
    assert await log.was_sent(day) is True
    assert await log.was_sent(date(1999, 1, 3)) is False
