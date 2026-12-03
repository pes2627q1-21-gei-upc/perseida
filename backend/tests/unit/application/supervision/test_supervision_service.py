"""SupervisionService: cached metrics and the paginated list (TG-79 criteris 2 i 3)."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.shared.cursor import encode_cursor
from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.application.supervision.supervision_service import (
    METRICS_CACHE_KEY,
    METRICS_TTL_SECONDS,
    SupervisionService,
)
from app.domain.shared.errors import ValidationError
from app.domain.supervision.errors import SUPERVISION_INVALID_CURSOR
from app.domain.supervision.models import EventFilter, EventPosition, SupervisedEvent
from tests.fakes.cache import FakeCache
from tests.fakes.supervision import FakeSupervisionRepository, make_metrics

NOW = datetime(2026, 12, 1, 18, 30, tzinfo=UTC)


def _event(days: int) -> SupervisedEvent:
    starts = NOW + timedelta(days=days)
    return SupervisedEvent(
        id=uuid.uuid7(),
        title=f"Esdeveniment {days}",
        category="lunar",
        source="catalog",
        starts_at=starts,
        ends_at=starts + timedelta(hours=2),
        subscriptions=days,
        posts=0,
        outings=1,
    )


# From the latest start to the earliest, as the repository returns them.
EVENTS = [_event(days) for days in (5, 4, 3, 2, 1)]


def _service(
    repo: FakeSupervisionRepository, cache: FakeCache | None = None
) -> tuple[SupervisionService, FakeCache]:
    cache = cache or FakeCache()
    return SupervisionService(repo, cache, clock=lambda: NOW), cache


async def test_c3_the_metrics_are_computed_at_now() -> None:
    repo = FakeSupervisionRepository()
    service, _ = _service(repo)

    metrics = await service.usage_metrics()

    assert metrics == make_metrics(NOW)
    assert repo.metrics_asked == [NOW]


async def test_c3_the_metrics_are_cached_five_minutes() -> None:
    repo = FakeSupervisionRepository()
    service, cache = _service(repo)

    first = await service.usage_metrics()
    second = await service.usage_metrics()

    assert first == second
    assert len(repo.metrics_asked) == 1
    assert cache.ttls[METRICS_CACHE_KEY] == METRICS_TTL_SECONDS == 300


async def test_c3_once_the_cache_expires_they_are_computed_again() -> None:
    repo = FakeSupervisionRepository()
    service, cache = _service(repo)
    await service.usage_metrics()

    cache.expire(METRICS_CACHE_KEY)
    await service.usage_metrics()

    assert len(repo.metrics_asked) == 2


async def test_c2_a_page_asks_one_more_to_know_if_there_is_a_next_one() -> None:
    repo = FakeSupervisionRepository(*EVENTS)
    service, _ = _service(repo)
    event_filter = EventFilter(category="lunar")

    page = await service.list_events(event_filter, cursor=None, limit=2)

    assert page.events == EVENTS[:2]
    assert page.next_cursor == encode_cursor(EVENTS[1].starts_at, EVENTS[1].id)
    assert repo.list_calls == [(event_filter, None, 3)]


async def test_c2_the_cursor_continues_after_the_last_event() -> None:
    repo = FakeSupervisionRepository(*EVENTS)
    service, _ = _service(repo)
    first = await service.list_events(EventFilter(), cursor=None, limit=2)

    second = await service.list_events(EventFilter(), cursor=first.next_cursor, limit=2)

    assert second.events == EVENTS[2:4]
    assert repo.list_calls[1][1] == EventPosition(
        starts_at=EVENTS[1].starts_at, id=EVENTS[1].id
    )


async def test_c2_the_last_page_has_no_cursor() -> None:
    service, _ = _service(FakeSupervisionRepository(*EVENTS))

    page = await service.list_events(EventFilter(), cursor=None, limit=5)

    assert page.events == EVENTS
    assert page.next_cursor is None


async def test_c2_no_events_is_an_empty_page() -> None:
    service, _ = _service(FakeSupervisionRepository())

    page = await service.list_events(EventFilter(), cursor=None, limit=20)

    assert page.events == []
    assert page.next_cursor is None


@pytest.mark.parametrize("cursor", ["not-a-cursor", "", "eyJ4IjoxfQ"])
async def test_c2_a_cursor_the_api_did_not_give_is_rejected(cursor: str) -> None:
    repo = FakeSupervisionRepository(*EVENTS)
    service, _ = _service(repo)

    with pytest.raises(ValidationError) as error:
        await service.list_events(EventFilter(), cursor=cursor, limit=2)

    assert error.value.code == SUPERVISION_INVALID_CURSOR
    assert repo.list_calls == []


@pytest.mark.parametrize(("asked", "sent"), [(0, 2), (500, 101)])
async def test_the_limit_is_kept_in_range(asked: int, sent: int) -> None:
    repo = FakeSupervisionRepository(*EVENTS)
    service, _ = _service(repo)

    await service.list_events(EventFilter(), cursor=None, limit=asked)

    assert repo.list_calls[0][2] == sent


class _AlwaysMissCache(FakeCache):
    """What the service sees with Redis down: RedisCache logs and misses."""

    async def get(self, key: str) -> str | None:
        return None


async def test_c3_with_redis_down_the_metrics_are_still_given() -> None:
    repo = FakeSupervisionRepository()
    service, _ = _service(repo, _AlwaysMissCache())

    await service.usage_metrics()
    await service.usage_metrics()

    # Nothing is cached, so each call computes them again (documented).
    assert len(repo.metrics_asked) == 2


async def test_c3_concurrent_misses_compute_the_metrics_once() -> None:
    repo = FakeSupervisionRepository()
    repo.release = asyncio.Event()
    service, _ = _service(repo)

    calls = [asyncio.create_task(service.usage_metrics()) for _ in range(3)]
    await asyncio.sleep(0)
    repo.release.set()
    results = await asyncio.gather(*calls)

    assert len(repo.metrics_asked) == 1
    assert results == [make_metrics(NOW)] * 3


async def test_c3_the_services_of_concurrent_requests_share_the_lock() -> None:
    # Review of PR #199 (ADR-0017): the lock comes from the lifespan, not from a
    # global of the module, and one service per request shares it.
    repo = FakeSupervisionRepository()
    repo.release = asyncio.Event()
    lock, cache = asyncio.Lock(), FakeCache()
    services = [
        SupervisionService(repo, cache, clock=lambda: NOW, lock=lock) for _ in range(3)
    ]

    calls = [asyncio.create_task(service.usage_metrics()) for service in services]
    await asyncio.sleep(0)
    repo.release.set()
    results = await asyncio.gather(*calls)

    assert len(repo.metrics_asked) == 1
    assert results == [make_metrics(NOW)] * 3


async def test_c3_services_with_their_own_lock_do_not_wait_for_each_other() -> None:
    # Without a shared lock nothing is global: each service has its own.
    repo = FakeSupervisionRepository()
    repo.release = asyncio.Event()
    services = [
        SupervisionService(repo, FakeCache(), clock=lambda: NOW) for _ in range(2)
    ]

    calls = [asyncio.create_task(service.usage_metrics()) for service in services]
    await asyncio.sleep(0)
    repo.release.set()
    await asyncio.gather(*calls)

    assert len(repo.metrics_asked) == 2


async def test_c3_with_the_database_down_it_fails_and_caches_nothing() -> None:
    repo = FakeSupervisionRepository(database_down=True)
    service, cache = _service(repo)

    with pytest.raises(ExternalServiceError) as error:
        await service.usage_metrics()

    assert error.value.code == DATABASE_UNAVAILABLE
    assert cache.values == {}
