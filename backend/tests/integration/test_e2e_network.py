"""TG-361: E2E mode never refreshes event sources from the internet."""

import os
from collections.abc import AsyncIterator, Iterator

import httpcore
import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.application.auth.test_login_service import TestLoginService
from app.infrastructure.e2e.transport import NoExternalHttp
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.push.disabled_sender import DisabledPushSender
from app.infrastructure.scheduler.dependencies import (
    get_job_scheduler,
    get_scheduler_settings,
)
from app.main import create_app, lifespan

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)


@pytest.fixture(autouse=True)
def fresh_scheduler_settings() -> Iterator[None]:
    """``get_scheduler_settings`` is cached: each test reads the environment it sets."""
    get_scheduler_settings.cache_clear()
    get_job_scheduler.cache_clear()
    yield
    get_scheduler_settings.cache_clear()
    get_job_scheduler.cache_clear()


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


def _enable_e2e_with_scheduler(monkeypatch: pytest.MonkeyPatch) -> None:
    """E2E mode with everything that must be switched off by the mode itself left on."""
    monkeypatch.setenv("APP_ENV", "e2e")
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    monkeypatch.setenv("GOOGLE_CLIENT_IDS", "test-client")
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("NASA_API_KEY", "test-key")
    monkeypatch.setenv("SCHEDULER_ENABLED", "true")


async def test_tg361_e2e_does_not_start_the_scheduler(
    monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine
) -> None:
    _enable_e2e_with_scheduler(monkeypatch)

    def no_scheduler() -> object:
        raise AssertionError("the scheduler was built in E2E mode")

    monkeypatch.setattr("app.main.get_job_scheduler", no_scheduler)
    app = create_app()
    async with lifespan(app):
        pass


async def test_tg361_e2e_replaces_fcm_with_the_disabled_sender(
    monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine
) -> None:
    _enable_e2e_with_scheduler(monkeypatch)

    def real_sender(*args: object, **kwargs: object) -> object:
        raise AssertionError("FCM was built in E2E mode")

    monkeypatch.setattr("app.main.build_push_sender", real_sender)
    monkeypatch.setattr("app.main.get_job_scheduler", lambda: None)
    app = create_app()
    async with lifespan(app):
        assert isinstance(app.state.push_service._sender, DisabledPushSender)


async def test_tg361_e2e_blocks_every_external_http_client(
    monkeypatch: pytest.MonkeyPatch, engine: AsyncEngine
) -> None:
    """Google, NASA, events, Spotwise, Open-Meteo and JPL: none reaches the net."""
    _enable_e2e_with_scheduler(monkeypatch)
    monkeypatch.setattr("app.main.get_job_scheduler", lambda: None)
    transports: list[object] = []
    real_client = httpx.AsyncClient

    class RecordingClient(real_client):  # type: ignore[valid-type, misc]
        def __init__(self, *args: object, **kwargs: object) -> None:
            transports.append(kwargs.get("transport"))
            super().__init__(*args, **kwargs)

    monkeypatch.setattr("app.main.httpx.AsyncClient", RecordingClient)
    app = create_app()
    async with lifespan(app):
        pass

    # Google (auth) and the five providers of the lifespan.
    assert len(transports) >= 6
    assert all(isinstance(t, NoExternalHttp) for t in transports)
