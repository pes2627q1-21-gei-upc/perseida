"""TG-361: destructive E2E reset refuses nonlocal backing services."""

from datetime import date
from uuid import UUID

import pytest
from sqlalchemy.ext.asyncio import create_async_engine

from app.infrastructure.e2e.seed import EVENT_ID, ROOM_ID, main, seed_data


@pytest.mark.parametrize(
    ("database_host", "redis_host"),
    [("remote.example.test", "cache"), ("db", "remote.example.test")],
)
async def test_tg361_seed_rejects_remote_services_before_connecting(
    monkeypatch: pytest.MonkeyPatch, database_host: str, redis_host: str
) -> None:
    for key, value in {
        "APP_ENV": "e2e",
        "E2E_LOGIN_ENABLED": "true",
        "POSTGRES_DB": "perseida_e2e",
        "POSTGRES_USER": "e2e",
        "POSTGRES_PASSWORD": "test",
        "POSTGRES_HOST": database_host,
        "POSTGRES_PORT": "5432",
        "REDIS_HOST": redis_host,
        "REDIS_PORT": "6379",
        "REDIS_DB": "15",
    }.items():
        monkeypatch.setenv(key, value)

    def no_connection(*args: object, **kwargs: object) -> None:
        raise AssertionError("seed attempted to connect")

    monkeypatch.setattr(
        "app.infrastructure.e2e.seed.create_async_engine", no_connection
    )
    with pytest.raises(RuntimeError):
        await main()


async def test_tg361_seed_data_refuses_unrelated_database(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "e2e")
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    engine = create_async_engine("postgresql+asyncpg://test:test@127.0.0.1/production")
    try:
        with pytest.raises(RuntimeError):
            await seed_data(engine, date(2030, 1, 1))
    finally:
        await engine.dispose()


@pytest.mark.parametrize("fixture_id", [EVENT_ID, ROOM_ID])
def test_tg361_seed_ids_satisfy_the_api_uuid_v7_contract(fixture_id: UUID) -> None:
    assert fixture_id.version == 7
