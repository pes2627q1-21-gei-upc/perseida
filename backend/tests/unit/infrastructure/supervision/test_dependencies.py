"""Wiring of the supervision service (TG-79, review of PR #199, ADR-0017)."""

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest

from app.infrastructure.supervision import dependencies
from app.infrastructure.supervision.dependencies import get_supervision_service
from tests.fakes.cache import FakeCache
from tests.fakes.supervision import FakeSupervisionRepository

SESSION_FACTORY = object()


def _conn() -> Any:
    """The request: the session factory and the lock that the lifespan leaves."""
    state = SimpleNamespace(
        session_factory=SESSION_FACTORY, supervision_metrics_lock=asyncio.Lock()
    )
    return SimpleNamespace(app=SimpleNamespace(state=state))


@pytest.fixture
def repo(monkeypatch: pytest.MonkeyPatch) -> FakeSupervisionRepository:
    """The SQL repository is replaced by the fake, built over the session factory."""
    fake = FakeSupervisionRepository()

    def build(session_factory: object) -> FakeSupervisionRepository:
        assert session_factory is SESSION_FACTORY
        return fake

    monkeypatch.setattr(dependencies, "SqlSupervisionRepository", build)
    return fake


async def test_c3_the_services_of_concurrent_requests_share_the_lifespan_lock(
    repo: FakeSupervisionRepository,
) -> None:
    repo.release = asyncio.Event()
    conn, cache = _conn(), FakeCache()
    services = [get_supervision_service(conn, cache) for _ in range(3)]

    calls = [asyncio.create_task(service.usage_metrics()) for service in services]
    await asyncio.sleep(0)
    repo.release.set()
    await asyncio.gather(*calls)

    assert len(repo.metrics_asked) == 1


async def test_c3_each_application_has_its_own_lock(
    repo: FakeSupervisionRepository,
) -> None:
    # Two lifespans (for example, two apps in the tests) do not share the lock.
    repo.release = asyncio.Event()
    services = [get_supervision_service(_conn(), FakeCache()) for _ in range(2)]

    calls = [asyncio.create_task(service.usage_metrics()) for service in services]
    await asyncio.sleep(0)
    repo.release.set()
    await asyncio.gather(*calls)

    assert len(repo.metrics_asked) == 2
