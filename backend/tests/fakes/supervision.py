from datetime import datetime

from app.domain.supervision.models import (
    EventFilter,
    EventPosition,
    SupervisedEvent,
    UsageMetrics,
    WindowCounts,
)


def make_metrics(at: datetime, total_users: int = 12) -> UsageMetrics:
    return UsageMetrics(
        generated_at=at,
        total_users=total_users,
        active_today=3,
        active_last_7_days=7,
        new_users=WindowCounts(last_7_days=2, last_30_days=5),
        subscriptions=WindowCounts(last_7_days=4, last_30_days=9),
        posts=WindowCounts(last_7_days=1, last_30_days=6),
        outings=WindowCounts(last_7_days=0, last_30_days=2),
        chat_messages=WindowCounts(last_7_days=20, last_30_days=80),
    )


class FakeSupervisionRepository:
    """Returns the events it holds (already in the order of the API) and records the
    calls."""

    def __init__(
        self, *events: SupervisedEvent, metrics: UsageMetrics | None = None
    ) -> None:
        self.events = list(events)
        self.metrics = metrics
        self.metrics_asked: list[datetime] = []
        self.list_calls: list[tuple[EventFilter, EventPosition | None, int]] = []

    async def usage_metrics(self, now: datetime) -> UsageMetrics:
        self.metrics_asked.append(now)
        return self.metrics or make_metrics(now)

    async def list_events(
        self, event_filter: EventFilter, after: EventPosition | None, limit: int
    ) -> list[SupervisedEvent]:
        self.list_calls.append((event_filter, after, limit))
        events = self.events
        if after is not None:
            events = [
                e for e in events if (e.starts_at, e.id) < (after.starts_at, after.id)
            ]
        return events[:limit]
