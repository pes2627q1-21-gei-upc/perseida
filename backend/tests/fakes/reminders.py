"""In-memory ports of the event reminders (TG-75), for the tests of the services."""

import uuid

from app.domain.events.models import AstronomicalEvent
from app.domain.notifications.models import LeadTime
from app.domain.notifications.reminders import DeliveryStatus, ReminderCandidate


class InMemoryReminderAudience:
    """Returns the candidates of the event it was given (``by_event``), or the
    default ``candidates`` for any other. Records every event asked for."""

    def __init__(self, *candidates: ReminderCandidate) -> None:
        self.candidates: list[ReminderCandidate] = list(candidates)
        self.by_event: dict[uuid.UUID, list[ReminderCandidate]] = {}
        self.asked: list[AstronomicalEvent] = []

    async def candidates_for(self, event: AstronomicalEvent) -> list[ReminderCandidate]:
        self.asked.append(event)
        return list(self.by_event.get(event.id, self.candidates))


class InMemoryReminderDeliveryLog:
    """One entry per (user, event, lead time), like the unique constraint of the
    table. ``claim`` inserts it once; ``recorded`` lists every status."""

    def __init__(self) -> None:
        self.entries: dict[tuple[uuid.UUID, uuid.UUID, LeadTime], DeliveryStatus] = {}

    async def recorded(self, event_id: uuid.UUID) -> dict[uuid.UUID, set[LeadTime]]:
        result: dict[uuid.UUID, set[LeadTime]] = {}
        for (user_id, entry_event, lead_time), _ in self.entries.items():
            if entry_event == event_id:
                result.setdefault(user_id, set()).add(lead_time)
        return result

    async def claim(
        self,
        user_id: uuid.UUID,
        event_id: uuid.UUID,
        lead_time: LeadTime,
        status: DeliveryStatus,
    ) -> bool:
        key = (user_id, event_id, lead_time)
        if key in self.entries:
            return False
        self.entries[key] = status
        return True

    async def mark_failed(
        self, user_id: uuid.UUID, event_id: uuid.UUID, lead_time: LeadTime
    ) -> None:
        key = (user_id, event_id, lead_time)
        if key in self.entries:
            self.entries[key] = DeliveryStatus.FAILED
