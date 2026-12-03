"""Event reminders (TG-75): which lead time is sent, which ones a user wants and
the text of the push."""

import uuid
from collections.abc import Collection
from datetime import datetime, timedelta
from enum import StrEnum

from pydantic import BaseModel, ConfigDict

from app.domain.devices.models import PushNotification
from app.domain.events.models import AstronomicalEvent, EventCategory
from app.domain.notifications.models import LeadTime, NotificationPreference
from app.domain.shared.language import Language

# Android notification channel of the reminders (created by the app).
REMINDER_ANDROID_CHANNEL = "event-reminders"
# Lead time of a user who never saved a preference.
DEFAULT_LEAD_TIMES = (LeadTime.ONE_DAY,)

_DELTAS = {
    LeadTime.ONE_HOUR: timedelta(hours=1),
    LeadTime.ONE_DAY: timedelta(days=1),
    LeadTime.SEVEN_DAYS: timedelta(days=7),
}

_CATEGORY_LABELS = {
    Language.CA: {
        EventCategory.LUNAR: "Esdeveniment lunar",
        EventCategory.SOLAR: "Esdeveniment solar",
        EventCategory.METEOR_SHOWER: "Pluja de meteors",
        EventCategory.LAUNCH: "Llançament",
    },
    Language.ES: {
        EventCategory.LUNAR: "Evento lunar",
        EventCategory.SOLAR: "Evento solar",
        EventCategory.METEOR_SHOWER: "Lluvia de meteoros",
        EventCategory.LAUNCH: "Lanzamiento",
    },
    Language.EN: {
        EventCategory.LUNAR: "Lunar event",
        EventCategory.SOLAR: "Solar event",
        EventCategory.METEOR_SHOWER: "Meteor shower",
        EventCategory.LAUNCH: "Launch",
    },
}
_LEAD_TIME_LABELS = {
    Language.CA: {
        LeadTime.ONE_HOUR: "d'aquí a 1 hora",
        LeadTime.ONE_DAY: "d'aquí a 1 dia",
        LeadTime.SEVEN_DAYS: "d'aquí a 7 dies",
    },
    Language.ES: {
        LeadTime.ONE_HOUR: "en 1 hora",
        LeadTime.ONE_DAY: "en 1 día",
        LeadTime.SEVEN_DAYS: "en 7 días",
    },
    Language.EN: {
        LeadTime.ONE_HOUR: "in 1 hour",
        LeadTime.ONE_DAY: "in 1 day",
        LeadTime.SEVEN_DAYS: "in 7 days",
    },
}
_TAP_TEXTS = {
    Language.CA: "Toca per veure'n els detalls.",
    Language.ES: "Toca para ver los detalles.",
    Language.EN: "Tap to see the details.",
}


class DeliveryStatus(StrEnum):
    """What happened to the reminder of one user, event and lead time. Any of them
    counts as handled: a reminder is never sent twice (ADR-0036)."""

    SENT = "sent"
    # The lead time passed without sending it (a nearer one was due).
    SKIPPED = "skipped"
    FAILED = "failed"


class LeadTimeDecision(BaseModel):
    """What to do for one user and event now: ``send`` this lead time (if any) and
    record ``skip`` as skipped, from the farthest to the nearest."""

    model_config = ConfigDict(frozen=True)

    send: LeadTime | None
    skip: tuple[LeadTime, ...]


class ReminderCandidate(BaseModel):
    """A user who may get the reminder of an event: their language, whether they
    are subscribed to it and the preference they saved (None if never)."""

    model_config = ConfigDict(frozen=True)

    user_id: uuid.UUID
    language: Language
    subscribed: bool
    preference: NotificationPreference | None


def select_lead_time(
    starts_at: datetime,
    lead_times: Collection[LeadTime],
    now: datetime,
    recorded: Collection[LeadTime],
) -> LeadTimeDecision:
    """Pick the lead time to send now.

    A lead time has arrived from ``starts_at - delta`` until the event starts. Of
    the arrived ones that are not ``recorded``, the nearest to the event is sent
    only when it is the nearest arrived one; the other pending ones are skipped.
    When the nearest arrived lead time is already recorded, nothing is sent and the
    pending ones are skipped.
    """
    arrived = sorted(
        (lt for lt in set(lead_times) if starts_at - _DELTAS[lt] <= now < starts_at),
        key=lambda lt: _DELTAS[lt],
    )
    pending = [lt for lt in arrived if lt not in recorded]
    send = pending[0] if pending and pending[0] == arrived[0] else None
    skipped = pending[1:] if send is not None else pending
    return LeadTimeDecision(send=send, skip=tuple(reversed(skipped)))


def reminder_lead_times(candidate: ReminderCandidate) -> tuple[LeadTime, ...]:
    """The lead times the user wants: those of their preference, or one day when
    they never saved one. A preference with notifications off (no categories) gives
    none, even if it has lead times and they are subscribed."""
    if candidate.preference is None:
        return DEFAULT_LEAD_TIMES
    if not candidate.preference.categories:
        return ()
    return candidate.preference.lead_times


def build_reminder(
    event: AstronomicalEvent, lead_time: LeadTime, language: Language
) -> PushNotification:
    """The push of an event reminder, in the user's language."""
    category = _CATEGORY_LABELS[language][event.category]
    return PushNotification(
        title=f"{category} {_LEAD_TIME_LABELS[language][lead_time]}",
        body=f"{event.title} · {_TAP_TEXTS[language]}",
        data={
            "type": "event_reminder",
            "event_id": str(event.id),
            "category": event.category.value,
            "lead_time": lead_time.value,
        },
        android_channel_id=REMINDER_ANDROID_CHANNEL,
    )
