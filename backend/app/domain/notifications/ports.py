import uuid
from datetime import date
from typing import Protocol

from app.domain.events.models import AstronomicalEvent
from app.domain.notifications.daily_image import Recipient
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.notifications.reminders import DeliveryStatus, ReminderCandidate


class NotificationPreferenceRepository(Protocol):
    """Stored notification preferences (TG-74), one per user."""

    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        """Return the preference of ``user_id``, or None if never saved."""
        ...

    async def save(self, preference: NotificationPreference) -> None:
        """Upsert: store the preference, replacing the one of the same user."""
        ...

    async def list_matching(
        self, category: NotificationCategory
    ) -> list[NotificationPreference]:
        """Return the preferences that include ``category`` (contract for TG-75).

        The lead time is not filtered here: the caller decides when to notify.
        """
        ...


class ReminderAudience(Protocol):
    """Who can receive the reminder of an event (TG-75)."""

    async def candidates_for(self, event: AstronomicalEvent) -> list[ReminderCandidate]:
        """Return each active user with a registered device who is subscribed to
        ``event``, whose saved preference matches it (category) or who
        never saved one. Each user appears once; the lead times are for the caller
        to decide (``reminder_lead_times``)."""
        ...


class ReminderDeliveryLog(Protocol):
    """Which reminders were already handled, one entry per user, event and lead
    time (TG-75, ADR-0036)."""

    async def recorded(self, event_id: uuid.UUID) -> dict[uuid.UUID, set[LeadTime]]:
        """Return the lead times already handled per user for ``event_id``, with
        any status (a failed one is not retried)."""
        ...

    async def claim(
        self,
        user_id: uuid.UUID,
        event_id: uuid.UUID,
        lead_time: LeadTime,
        status: DeliveryStatus,
    ) -> bool:
        """Record the entry if there is none: True when this call recorded it,
        False when it already existed (its status is kept)."""
        ...

    async def mark_failed(
        self, user_id: uuid.UUID, event_id: uuid.UUID, lead_time: LeadTime
    ) -> None:
        """Set the entry to failed; does nothing if there is none."""
        ...


class DailyImageSource(Protocol):
    """The picture of the day that is published now (TG-878)."""

    async def latest_date(self) -> date:
        """Date of the newest picture: yesterday's until today's is published."""
        ...


class DailyImageAudience(Protocol):
    """Who gets the picture of the day (TG-878)."""

    async def recipients(self) -> list[Recipient]:
        """Each active user with a registered device who did not turn it off."""
        ...


class DailyImageLog(Protocol):
    """Which days were already announced (TG-878)."""

    async def was_sent(self, day: date) -> bool: ...

    async def claim(self, day: date) -> bool:
        """Record the day: True when this call recorded it."""
        ...
