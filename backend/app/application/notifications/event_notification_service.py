"""Send the reminders of the upcoming events (TG-75, ADR-0036)."""

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from pydantic import BaseModel, ConfigDict

from app.application.devices.device_service import PushService
from app.application.events.event_service import EventService
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.models import AstronomicalEvent
from app.domain.events.ports import EventRepository
from app.domain.notifications.models import LeadTime
from app.domain.notifications.ports import ReminderAudience, ReminderDeliveryLog
from app.domain.notifications.reminders import (
    DEFAULT_LEAD_TIMES,
    DeliveryStatus,
    ReminderCandidate,
    build_reminder,
    reminder_lead_times,
    select_lead_time,
)
from app.domain.shared.errors import NotFoundError
from app.domain.shared.language import Language

logger = logging.getLogger(__name__)

# Reminders look at the events that start within this many days (the largest
# lead time).
LOOKAHEAD_DAYS = 7


def _utc_now() -> datetime:
    return datetime.now(UTC)


class RunSummary(BaseModel):
    """Counts of one run of the reminders."""

    model_config = ConfigDict(frozen=True)

    events_reviewed: int
    sent: int
    skipped: int
    errors: int


class EventNotificationService:
    """Sends each user the reminder of an event at the lead time they want, once.

    ``run`` is meant for the scheduler: it never raises. A reminder is claimed in
    the delivery log before it is sent, so two runs never send it twice; a failed
    send is marked failed and not retried (ADR-0036).
    """

    def __init__(
        self,
        events: EventService,
        audience: ReminderAudience,
        log: ReminderDeliveryLog,
        push: PushService,
        event_repository: EventRepository,
        now: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._events = events
        self._audience = audience
        self._log = log
        self._push = push
        self._event_repository = event_repository
        self._now = now

    async def run(self) -> RunSummary:
        """Send the due reminders of the events of the next days."""
        try:
            events = await self._events.upcoming(LOOKAHEAD_DAYS)
        except Exception as exc:
            logger.warning(
                "Event reminders run failed",
                extra={"error": type(exc).__name__},
            )
            return self._finish(0, 0, 0, 1)
        sent = skipped = errors = 0
        for event in events:
            try:
                event_sent, event_skipped, event_errors = await self._review(event)
            except Exception as exc:
                self._log_error("Event reminders review failed", event, exc)
                event_sent, event_skipped, event_errors = 0, 0, 1
            sent += event_sent
            skipped += event_skipped
            errors += event_errors
        return self._finish(len(events), sent, skipped, errors)

    async def send_test(
        self, event_id: uuid.UUID, admin_id: uuid.UUID, language: Language
    ) -> int:
        """Send the reminder of an event to one admin only; nothing is recorded.

        The lead time is the nearest one that has arrived, or one day.

        Returns:
            The devices reached.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND`` if the event is not stored.
        """
        event = await self._event_repository.get(event_id)
        if event is None:
            raise NotFoundError(EVENT_NOT_FOUND, "Event does not exist")
        decision = select_lead_time(
            event.starts_at, tuple(LeadTime), self._now(), recorded=()
        )
        lead_time = decision.send or DEFAULT_LEAD_TIMES[0]
        return await self._push.send_to_user(
            admin_id, build_reminder(event, lead_time, language)
        )

    @staticmethod
    def _finish(reviewed: int, sent: int, skipped: int, errors: int) -> RunSummary:
        summary = RunSummary(
            events_reviewed=reviewed, sent=sent, skipped=skipped, errors=errors
        )
        logger.info("Event reminders run", extra=summary.model_dump())
        return summary

    async def _review(self, event: AstronomicalEvent) -> tuple[int, int, int]:
        """Return ``(sent, skipped, errors)`` for one event."""
        sent = skipped = errors = 0
        if not self._can_have_due_lead_time(event):
            return 0, 0, 0
        candidates = await self._audience.candidates_for(event)
        recorded = await self._log.recorded(event.id)
        for candidate in candidates:
            try:
                user_sent, user_skipped, failed = await self._remind(
                    event, candidate, recorded.get(candidate.user_id, set())
                )
            except Exception as exc:
                self._log_error("Event reminder user failed", event, exc)
                user_sent, user_skipped, failed = 0, 0, 1
            sent += user_sent
            skipped += user_skipped
            errors += failed
        return sent, skipped, errors

    def _can_have_due_lead_time(self, event: AstronomicalEvent) -> bool:
        """False for an event that already started or is farther than the largest
        lead time: no lead time can be due, so the audience is not loaded."""
        now = self._now()
        return now < event.starts_at <= now + timedelta(days=LOOKAHEAD_DAYS)

    @staticmethod
    def _log_error(message: str, event: AstronomicalEvent, exc: Exception) -> None:
        logger.warning(
            message,
            extra={"event_id": str(event.id), "error": type(exc).__name__},
        )

    async def _remind(
        self,
        event: AstronomicalEvent,
        candidate: ReminderCandidate,
        recorded: set[LeadTime],
    ) -> tuple[int, int, int]:
        decision = select_lead_time(
            event.starts_at, reminder_lead_times(candidate), self._now(), recorded
        )
        skipped = 0
        for lead_time in decision.skip:
            if await self._log.claim(
                candidate.user_id, event.id, lead_time, DeliveryStatus.SKIPPED
            ):
                skipped += 1
        if decision.send is None:
            return 0, skipped, 0
        sent, failed = await self._send(event, candidate, decision.send)
        return sent, skipped, failed

    async def _send(
        self,
        event: AstronomicalEvent,
        candidate: ReminderCandidate,
        lead_time: LeadTime,
    ) -> tuple[int, int]:
        """Return ``(sent, failed)``: both 0 when another run claimed it first.

        A send that reaches no device counts as failed.
        """
        user_id = candidate.user_id
        if not await self._log.claim(user_id, event.id, lead_time, DeliveryStatus.SENT):
            return 0, 0
        try:
            reached = await self._push.send_to_user(
                user_id, build_reminder(event, lead_time, candidate.language)
            )
        except Exception as exc:
            await self._fail(event, user_id, lead_time, type(exc).__name__)
            return 0, 1
        if reached == 0:
            await self._fail(event, user_id, lead_time, "NoDevicesReached")
            return 0, 1
        return 1, 0

    async def _fail(
        self,
        event: AstronomicalEvent,
        user_id: uuid.UUID,
        lead_time: LeadTime,
        reason: str,
    ) -> None:
        logger.warning(
            "Event reminder failed",
            extra={
                "event_id": str(event.id),
                "lead_time": lead_time.value,
                "error": reason,
            },
        )
        try:
            await self._log.mark_failed(user_id, event.id, lead_time)
        except Exception as exc:
            self._log_error("Event reminder mark failed failed", event, exc)
