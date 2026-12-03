from datetime import datetime
from typing import Protocol

from app.domain.supervision.models import (
    EventFilter,
    EventPosition,
    SupervisedEvent,
    UsageMetrics,
)


class SupervisionRepository(Protocol):
    """Read-only figures of the platform for the admin panel (TG-79)."""

    async def usage_metrics(self, now: datetime) -> UsageMetrics:
        """Return the usage figures at ``now`` (UTC).

        Only active accounts that are not deleted count as users. A user is
        active on a day if they signed in or kept their streak that day. The
        activity counts every row, whatever the account of its author. The
        periods are whole UTC days (``UsageWindows``).

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def list_events(
        self, event_filter: EventFilter, after: EventPosition | None, limit: int
    ) -> list[SupervisedEvent]:
        """Return up to ``limit`` events that match, after ``after``.

        Ordered by ``starts_at`` and ``id``, both descending.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...
