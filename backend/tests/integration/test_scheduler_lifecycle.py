import asyncio
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine

from app.application.health.health_service import HealthService
from app.infrastructure.health.dependencies import get_health_service
from app.infrastructure.scheduler.dependencies import (
    get_job_scheduler,
    get_scheduler_settings,
)
from app.main import create_app
from tests.fakes.health import FakeHealthCheck


def _clear_caches() -> None:
    get_scheduler_settings.cache_clear()
    get_job_scheduler.cache_clear()


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for key, value in {
        "POSTGRES_DB": "test",
        "POSTGRES_USER": "test",
        "POSTGRES_PASSWORD": "test",
        "POSTGRES_HOST": "127.0.0.1",
        "POSTGRES_PORT": "1",
        "REDIS_HOST": "127.0.0.1",
        "REDIS_PORT": "1",
        "GOOGLE_CLIENT_IDS": "test.apps.googleusercontent.com",
        "JWT_SECRET": "t" * 32,
        "NASA_API_KEY": "test-nasa-api-key",
    }.items():
        monkeypatch.setenv(key, value)
    monkeypatch.delenv("SCHEDULER_ENABLED", raising=False)
    _clear_caches()
    yield
    _clear_caches()


@pytest.fixture
def app() -> FastAPI:
    return create_app()


async def _health(app: FastAPI) -> dict[str, object]:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get("/api/health")
    assert response.status_code == 200
    body: dict[str, object] = response.json()
    return body


async def test_scheduler_starts_and_stops_with_the_app(app: FastAPI) -> None:
    scheduler = get_job_scheduler()
    assert scheduler.running is False

    async with app.router.lifespan_context(app):
        assert scheduler.running is True

    assert scheduler.running is False


async def test_health_reports_the_scheduler_while_the_app_runs(app: FastAPI) -> None:
    async with app.router.lifespan_context(app):
        body = await _health(app)

    # PostgreSQL and Redis point to a closed port here: they are reported down.
    assert body == {
        "status": "down",
        "components": {
            "app": "ok",
            "postgres": "down",
            "redis": "down",
            "scheduler": "ok",
        },
    }


async def test_disabled_scheduler_is_not_started_nor_reported(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")

    async with app.router.lifespan_context(app):
        assert get_job_scheduler().running is False
        body = await _health(app)

    assert body == {
        "status": "down",
        "components": {"app": "ok", "postgres": "down", "redis": "down"},
    }


async def test_api_keeps_responding_while_a_job_runs(app: FastAPI) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def blocked() -> None:
        started.set()
        await release.wait()

    async with app.router.lifespan_context(app):
        get_job_scheduler().add_interval_job("blocked", blocked, seconds=0.05)
        await asyncio.wait_for(started.wait(), 3)

        # Fake checks: the point is that a running job does not block the API,
        # not the 2 s limit of the PostgreSQL and Redis checks.
        app.dependency_overrides[get_health_service] = lambda: HealthService(
            [FakeHealthCheck("app")]
        )
        body = await asyncio.wait_for(_health(app), 1)
        release.set()

    assert body["status"] == "ok"


async def test_engine_is_disposed_when_job_registration_fails(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    disposed = False
    real_dispose = AsyncEngine.dispose

    async def tracking_dispose(self: AsyncEngine, close: bool = True) -> None:
        nonlocal disposed
        disposed = True
        await real_dispose(self, close)

    def failing_register(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("registration failed")

    monkeypatch.setattr(AsyncEngine, "dispose", tracking_dispose)
    monkeypatch.setattr("app.main.register_jobs", failing_register)

    with pytest.raises(RuntimeError, match="registration failed"):
        async with app.router.lifespan_context(app):
            pass

    assert disposed is True
    assert get_job_scheduler().running is False


async def test_redis_client_has_timeouts(app: FastAPI) -> None:
    async with app.router.lifespan_context(app):
        kwargs = app.state.redis.connection_pool.connection_kwargs

    assert kwargs["socket_connect_timeout"] == 2.0
    assert kwargs["socket_timeout"] == 2.0


async def test_redis_is_closed_when_startup_fails(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    closed = False
    real_aclose = Redis.aclose

    async def tracking_aclose(
        self: Redis, close_connection_pool: bool | None = None
    ) -> None:
        nonlocal closed
        closed = True
        await real_aclose(self, close_connection_pool)

    def failing_engine(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("engine failed")

    monkeypatch.setattr(Redis, "aclose", tracking_aclose)
    monkeypatch.setattr("app.main.create_async_engine", failing_engine)

    with pytest.raises(RuntimeError, match="engine failed"):
        async with app.router.lifespan_context(app):
            pass

    assert closed is True


async def test_tg75_the_lifespan_registers_the_event_notification_job(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    # TG-75 (#774): the interval comes from EVENT_NOTIFICATIONS_INTERVAL_SECONDS.
    from app.application.notifications.event_notification_service import (
        EventNotificationService,
    )

    monkeypatch.setenv("EVENT_NOTIFICATIONS_INTERVAL_SECONDS", "120")
    calls: list[tuple[tuple[object, ...], dict[str, object]]] = []

    def recording_register(*args: object, **kwargs: object) -> None:
        calls.append((args, kwargs))

    monkeypatch.setattr("app.main.register_jobs", recording_register)

    async with app.router.lifespan_context(app):
        pass

    assert len(calls) == 1
    args, kwargs = calls[0]
    assert args[0] is get_job_scheduler()
    assert isinstance(args[1], EventNotificationService)
    assert kwargs == {"interval_seconds": 120}


async def test_tg75_c1_lifespan_uses_the_shared_event_service_builder(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.application.events.event_service import EventService

    service = object()
    calls: list[tuple[object, ...]] = []

    def build_event_service(*args: object) -> EventService:
        calls.append(args)
        return service  # type: ignore[return-value]

    monkeypatch.setattr(
        "app.main.build_event_service", build_event_service, raising=False
    )

    async with app.router.lifespan_context(app):
        notifications = app.state.event_notification_service

    assert len(calls) == 1
    assert notifications._events is service


async def test_tg75_a_disabled_scheduler_registers_no_jobs(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    calls: list[object] = []
    monkeypatch.setattr("app.main.register_jobs", lambda *a, **k: calls.append((a, k)))

    async with app.router.lifespan_context(app):
        pass

    assert calls == []


async def test_tg81_the_lifespan_runs_the_moderation_worker_and_cancels_it(
    app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    # TG-81 criteris 4, 5 i 6: the worker takes the queue while the app runs.
    from app.application.moderation.worker import ModerationWorker

    started = asyncio.Event()
    cancelled = asyncio.Event()

    async def tracking_run(self: ModerationWorker) -> None:
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.set()
            raise

    monkeypatch.setattr(ModerationWorker, "run", tracking_run)

    async with app.router.lifespan_context(app):
        await asyncio.wait_for(started.wait(), 3)
        assert cancelled.is_set() is False

    assert cancelled.is_set() is True
