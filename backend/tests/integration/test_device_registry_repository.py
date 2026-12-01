"""SqlDeviceRegistry against PostgreSQL for real (TG-73, criteris 1, 2, 3, 4 i 7):
upsert per token, ownership, purge, cascade and concurrency.

Real commits (the concurrent test needs them). Each test cleans only its own
users and tokens, so the database is left as it was found.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import TextClause, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.devices.models import Platform
from app.domain.users.models import User
from app.infrastructure.devices.repository import SqlDeviceRegistry
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "device-repo"
# Explicit, without relying on the cascades these tests check.
DELETE_OWN_ROWS = (
    text("DELETE FROM device_registrations WHERE token LIKE :prefix"),
    text(
        "DELETE FROM device_registrations WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
)
COUNT_OF_TOKEN = text("SELECT count(*) FROM device_registrations WHERE token = :token")
COUNT_OF_USER = text("SELECT count(*) FROM device_registrations WHERE user_id = :user")


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _no_leftovers(_schema_at_head: None) -> Iterator[None]:
    yield

    async def leftovers() -> int:
        engine = create_async_engine(DatabaseSettings().database_url)
        try:
            async with engine.connect() as connection:
                return int(
                    await connection.scalar(
                        text(
                            "SELECT count(*) FROM device_registrations"
                            " WHERE token LIKE :prefix"
                        ),
                        {"prefix": f"{PREFIX}-%"},
                    )
                    or 0
                )
        finally:
            await engine.dispose()

    assert asyncio.run(leftovers()) == 0


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%"})
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def registry(sessions: async_sessionmaker[AsyncSession]) -> SqlDeviceRegistry:
    return SqlDeviceRegistry(sessions)


async def _user(sessions: async_sessionmaker[AsyncSession]) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    return await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )


def _token() -> str:
    return f"{PREFIX}-{uuid.uuid4().hex}"


async def _count(
    engine: AsyncEngine, statement: TextClause, **params: str | uuid.UUID
) -> int:
    async with engine.connect() as connection:
        return int(await connection.scalar(statement, params) or 0)


async def test_tg73_c1_register_stores_one_row_of_the_user(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()

    device = await registry.register(user.id, token, Platform.ANDROID)

    assert (device.user_id, device.token, device.platform) == (
        user.id,
        token,
        Platform.ANDROID,
    )
    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text(
                    "SELECT id, user_id, platform FROM device_registrations"
                    " WHERE token = :token"
                ),
                {"token": token},
            )
        ).one()
    assert tuple(row) == (device.id, user.id, "android")
    assert await registry.tokens_of(user.id) == [token]


async def test_tg73_c2_registering_again_keeps_one_row_and_renews_updated_at(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()

    first = await registry.register(user.id, token, Platform.ANDROID)
    second = await registry.register(user.id, token, Platform.IOS)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 1
    assert (second.id, second.created_at) == (first.id, first.created_at)
    assert second.updated_at > first.updated_at
    assert second.platform == Platform.IOS
    async with engine.connect() as connection:
        stored = (
            await connection.execute(
                text(
                    "SELECT id, created_at, updated_at, platform"
                    " FROM device_registrations WHERE token = :token"
                ),
                {"token": token},
            )
        ).one()
    assert tuple(stored) == (first.id, first.created_at, second.updated_at, "ios")


async def test_tg73_c3_a_token_registered_by_another_user_moves_to_them(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user_a, user_b = await _user(sessions), await _user(sessions)
    token = _token()
    await registry.register(user_a.id, token, Platform.ANDROID)

    moved = await registry.register(user_b.id, token, Platform.ANDROID)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 1
    assert moved.user_id == user_b.id
    assert await registry.tokens_of(user_a.id) == []
    assert await registry.tokens_of(user_b.id) == [token]


async def test_tg73_c4_unregister_deletes_the_token_of_the_user(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()
    await registry.register(user.id, token, Platform.IOS)

    await registry.unregister(user.id, token)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 0
    assert await registry.tokens_of(user.id) == []


async def test_tg73_c4_unregister_ignores_the_token_of_another_user(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    owner, other = await _user(sessions), await _user(sessions)
    token = _token()
    await registry.register(owner.id, token, Platform.ANDROID)

    await registry.unregister(other.id, token)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 1
    assert await registry.tokens_of(owner.id) == [token]


async def test_tg73_c4_unregister_of_an_unknown_token_does_nothing(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, kept = await _user(sessions), _token()
    await registry.register(user.id, kept, Platform.ANDROID)

    await registry.unregister(user.id, _token())

    assert await _count(engine, COUNT_OF_USER, user=user.id) == 1


async def test_tg73_c4_unregister_by_google_sub_deletes_the_token_of_the_owner(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()
    await registry.register(user.id, token, Platform.IOS)

    await registry.unregister_by_google_sub(user.google_sub, token)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 0


async def test_tg73_c4_unregister_by_google_sub_ignores_the_token_of_another_user(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    owner, other = await _user(sessions), await _user(sessions)
    token = _token()
    await registry.register(owner.id, token, Platform.ANDROID)

    await registry.unregister_by_google_sub(other.google_sub, token)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 1


async def test_tg73_c4_unregister_by_google_sub_keeps_the_other_tokens_of_the_user(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    user, gone, kept = await _user(sessions), _token(), _token()
    await registry.register(user.id, gone, Platform.ANDROID)
    await registry.register(user.id, kept, Platform.ANDROID)

    await registry.unregister_by_google_sub(user.google_sub, gone)

    assert await registry.tokens_of(user.id) == [kept]


async def test_tg73_c4_unregister_by_google_sub_of_unknown_values_does_nothing(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()
    await registry.register(user.id, token, Platform.ANDROID)

    await registry.unregister_by_google_sub(user.google_sub, _token())
    await registry.unregister_by_google_sub(f"{PREFIX}-no-such-sub", token)

    assert await _count(engine, COUNT_OF_USER, user=user.id) == 1


@pytest.mark.parametrize("status", ["suspended", "banned"])
async def test_tg73_c5_unregister_by_google_sub_ignores_the_account_status(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
    status: str,
) -> None:
    user, token = await _user(sessions), _token()
    await registry.register(user.id, token, Platform.ANDROID)
    async with engine.begin() as connection:
        await connection.execute(
            text("UPDATE users SET status = :status WHERE id = :user"),
            {"status": status, "user": user.id},
        )

    await registry.unregister_by_google_sub(user.google_sub, token)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 0


async def test_tg73_c5_unregister_by_google_sub_works_for_a_deleted_account(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()
    await registry.register(user.id, token, Platform.ANDROID)
    async with engine.begin() as connection:
        await connection.execute(
            text("UPDATE users SET deleted_at = now() WHERE id = :user"),
            {"user": user.id},
        )

    await registry.unregister_by_google_sub(user.google_sub, token)

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 0


async def test_tg73_c7_purge_deletes_only_the_given_tokens_of_any_user(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user_a, user_b = await _user(sessions), await _user(sessions)
    dead_a, dead_b, kept_a, kept_b = _token(), _token(), _token(), _token()
    await registry.register(user_a.id, dead_a, Platform.ANDROID)
    await registry.register(user_a.id, kept_a, Platform.ANDROID)
    await registry.register(user_b.id, dead_b, Platform.IOS)
    await registry.register(user_b.id, kept_b, Platform.IOS)

    await registry.purge([dead_a, dead_b, _token()])

    assert await registry.tokens_of(user_a.id) == [kept_a]
    assert await registry.tokens_of(user_b.id) == [kept_b]
    assert await _count(engine, COUNT_OF_TOKEN, token=dead_a) == 0
    assert await _count(engine, COUNT_OF_TOKEN, token=dead_b) == 0


async def test_tg73_c7_purge_of_an_empty_list_is_a_no_op(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    user, token = await _user(sessions), _token()
    await registry.register(user.id, token, Platform.ANDROID)

    await registry.purge([])

    assert await registry.tokens_of(user.id) == [token]


async def test_tg73_a_user_with_several_devices_gets_all_their_tokens(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    user, other = await _user(sessions), await _user(sessions)
    tokens = [_token(), _token(), _token()]
    for token in tokens:
        await registry.register(user.id, token, Platform.ANDROID)
    await registry.register(other.id, _token(), Platform.IOS)

    assert sorted(await registry.tokens_of(user.id)) == sorted(tokens)


async def test_tg73_a_user_without_devices_has_no_tokens(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    assert await registry.tokens_of((await _user(sessions)).id) == []


async def test_tg73_deleting_the_user_deletes_their_devices(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user = await _user(sessions)
    await registry.register(user.id, _token(), Platform.ANDROID)
    await registry.register(user.id, _token(), Platform.IOS)
    async with engine.begin() as connection:
        await connection.execute(
            text("DELETE FROM user_identities WHERE user_id = :user"), {"user": user.id}
        )
        await connection.execute(
            text("DELETE FROM users WHERE id = :user"), {"user": user.id}
        )

    assert await _count(engine, COUNT_OF_USER, user=user.id) == 0


async def test_tg73_c2_concurrent_registers_of_a_token_leave_a_single_row(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user, token = await _user(sessions), _token()

    results = await asyncio.gather(
        *(registry.register(user.id, token, Platform.ANDROID) for _ in range(5))
    )

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 1
    assert len({device.id for device in results}) == 1


async def test_tg73_c3_concurrent_registers_by_two_users_leave_a_single_row(
    registry: SqlDeviceRegistry,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    user_a, user_b = await _user(sessions), await _user(sessions)
    token = _token()

    await asyncio.gather(
        registry.register(user_a.id, token, Platform.ANDROID),
        registry.register(user_b.id, token, Platform.IOS),
    )

    assert await _count(engine, COUNT_OF_TOKEN, token=token) == 1
