"""SqlSenderNameLookup against PostgreSQL for real (TG-73, task #449).

Reads ``users.display_name``: ``None`` if the user does not exist, is deleted or has
no name. Each test cleans only its own users.
"""

import os
import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.users.models import User
from app.infrastructure.direct_chat.fcm_push_notifier import SenderNameLookup
from app.infrastructure.direct_chat.user_directory import SqlSenderNameLookup
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "sender-name"


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        async with engine.begin() as connection:
            await connection.execute(
                text(
                    "DELETE FROM user_identities WHERE user_id IN"
                    " (SELECT id FROM users WHERE email LIKE :prefix)"
                ),
                {"prefix": f"{PREFIX}-%"},
            )
            await connection.execute(
                text("DELETE FROM users WHERE email LIKE :prefix"),
                {"prefix": f"{PREFIX}-%"},
            )
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def lookup(sessions: async_sessionmaker[AsyncSession]) -> SenderNameLookup:
    adapter: SenderNameLookup = SqlSenderNameLookup(sessions)
    return adapter


async def _user(
    sessions: async_sessionmaker[AsyncSession], display_name: str = "Ada"
) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    return await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name=display_name,
        )
    )


async def _execute(engine: AsyncEngine, sql: str, **params: object) -> None:
    async with engine.begin() as connection:
        await connection.execute(text(sql), params)


async def test_tg73_returns_the_display_name_of_the_user(
    lookup: SenderNameLookup, sessions: async_sessionmaker[AsyncSession]
) -> None:
    user = await _user(sessions, "Ana Soler")

    assert await lookup.display_name(user.id) == "Ana Soler"


async def test_tg73_an_unknown_user_has_no_name(lookup: SenderNameLookup) -> None:
    assert await lookup.display_name(uuid.uuid7()) is None


async def test_tg73_a_user_without_a_name_has_no_name(
    lookup: SenderNameLookup,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user = await _user(sessions)
    await _execute(
        engine, "UPDATE users SET display_name = NULL WHERE id = :id", id=user.id
    )

    assert await lookup.display_name(user.id) is None


async def test_tg73_a_deleted_user_has_no_name(
    lookup: SenderNameLookup,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user = await _user(sessions)
    await _execute(
        engine, "UPDATE users SET deleted_at = now() WHERE id = :id", id=user.id
    )

    assert await lookup.display_name(user.id) is None


async def test_tg73_an_unreachable_database_is_database_unavailable() -> None:
    dead = create_async_engine("postgresql+asyncpg://u:p@127.0.0.1:1/none")
    try:
        with pytest.raises(ExternalServiceError) as error:
            await SqlSenderNameLookup(
                async_sessionmaker(dead, expire_on_commit=False)
            ).display_name(uuid.uuid7())
        assert error.value.code == DATABASE_UNAVAILABLE
    finally:
        await dead.dispose()
