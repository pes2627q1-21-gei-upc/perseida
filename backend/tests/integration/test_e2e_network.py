"""TG-361: E2E mode never refreshes event sources from the internet."""

import os
from collections.abc import AsyncIterator

import httpcore
import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.application.auth.test_login_service import TestLoginService
from app.infrastructure.persistence.config import DatabaseSettings
from app.main import create_app, lifespan

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        await engine.dispose()


async def test_tg361_e2e_disables_event_sources(
    monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine
) -> None:
    monkeypatch.setenv("APP_ENV", "e2e")
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    monkeypatch.setenv("GOOGLE_CLIENT_IDS", "test-client")
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("NASA_API_KEY", "test-key")
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    app = create_app()
    async with lifespan(app):
        assert app.state.event_sources == []


async def test_tg361_e2e_builds_the_test_login_service_once(
    monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine
) -> None:
    monkeypatch.setenv("APP_ENV", "e2e")
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    monkeypatch.setenv("GOOGLE_CLIENT_IDS", "test-client")
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("NASA_API_KEY", "test-key")
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    app = create_app()
    async with lifespan(app):
        assert isinstance(app.state.test_login_service, TestLoginService)


async def test_tg361_e2e_blocks_nasa_network(
    monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine
) -> None:
    monkeypatch.setenv("APP_ENV", "e2e")
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    monkeypatch.setenv("GOOGLE_CLIENT_IDS", "test-client")
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("NASA_API_KEY", "test-key")
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")

    async def fail_if_network(*args: object, **kwargs: object) -> None:
        raise AssertionError("a network transport was reached")

    monkeypatch.setattr(
        httpcore.AsyncConnectionPool, "handle_async_request", fail_if_network
    )
    app = create_app()
    async with lifespan(app):
        with pytest.raises(httpx.RequestError):
            await app.state.nasa_http.get("https://example.test/no-network")
