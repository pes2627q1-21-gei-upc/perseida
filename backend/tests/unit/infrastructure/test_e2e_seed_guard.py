"""TG-361: destructive E2E reset refuses nonlocal backing services."""

import pytest

from app.e2e.seed import main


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

    monkeypatch.setattr("app.e2e.seed.create_async_engine", no_connection)
    with pytest.raises(RuntimeError):
        await main()
