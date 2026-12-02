import asyncio
import weakref
from collections.abc import Callable
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, TypeAdapter

from app.application.shared.cache import get_or_load
from app.application.shared.cursor import decode_cursor, encode_cursor
from app.domain.shared.ports import Cache
from app.domain.supervision.errors import SUPERVISION_INVALID_CURSOR
from app.domain.supervision.models import (
    PAGE_MAX_LIMIT,
    EventFilter,
    EventPosition,
    SupervisedEvent,
    UsageMetrics,
)
from app.domain.supervision.ports import SupervisionRepository

METRICS_CACHE_KEY = "supervision:metrics"
# The figures of the moment: five minutes old at most, and the counts run once.
METRICS_TTL_SECONDS = 300

_METRICS = TypeAdapter(UsageMetrics)

# One computation at a time per worker: concurrent misses wait and then find the
# cached figures. With Redis down every call computes them again, one after the
# other; across workers the cache is the only guard (accepted: staff only).
# One lock per event loop: an asyncio.Lock belongs to the loop that first waits on it.
_METRICS_LOCKS: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = (
    weakref.WeakKeyDictionary()
)


def _metrics_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _METRICS_LOCKS.get(loop)
    if lock is None:
        lock = _METRICS_LOCKS[loop] = asyncio.Lock()
    return lock


class SupervisedEventPage(BaseModel):
    model_config = ConfigDict(frozen=True)

    events: list[SupervisedEvent]
    next_cursor: str | None


def _utc_now() -> datetime:
    return datetime.now(UTC)


class SupervisionService:
    """Supervision of the published events and usage metrics (TG-79).

    The access by role is checked before (``require_role``): this service only
    reads.
    """

    def __init__(
        self,
        repository: SupervisionRepository,
        cache: Cache,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._repository = repository
        self._cache = cache
        self._clock = clock

    async def usage_metrics(self) -> UsageMetrics:
        """Return the usage figures, cached ``METRICS_TTL_SECONDS``.

        Concurrent calls of a worker compute them once (``_metrics_lock``).

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE on a miss with the
                database down; nothing is cached then.
        """

        async def load() -> UsageMetrics:
            return await self._repository.usage_metrics(self._clock())

        async with _metrics_lock():
            return await get_or_load(
                self._cache, METRICS_CACHE_KEY, load, _METRICS, METRICS_TTL_SECONDS
            )

    async def list_events(
        self, event_filter: EventFilter, *, cursor: str | None, limit: int
    ) -> SupervisedEventPage:
        """Return a page of events, from the latest start to the earliest.

        ``limit`` must be ``1..PAGE_MAX_LIMIT`` (the router checks it).

        Raises:
            ValidationError: SUPERVISION_INVALID_CURSOR for a cursor the API did
                not give.
            ExternalServiceError: if the database is unavailable.
        """
        limit = max(1, min(limit, PAGE_MAX_LIMIT))
        after = None
        if cursor is not None:
            starts_at, event_id = decode_cursor(cursor, SUPERVISION_INVALID_CURSOR)
            after = EventPosition(starts_at=starts_at, id=event_id)
        rows = await self._repository.list_events(event_filter, after, limit + 1)
        events = rows[:limit]
        next_cursor = (
            encode_cursor(events[-1].starts_at, events[-1].id)
            if len(rows) > limit
            else None
        )
        return SupervisedEventPage(events=events, next_cursor=next_cursor)
