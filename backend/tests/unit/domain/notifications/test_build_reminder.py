"""Text of the event reminder push (TG-75, tasca #771)."""

from datetime import UTC, datetime

import pytest

from app.domain.events.models import EventCategory
from app.domain.notifications.models import LeadTime
from app.domain.notifications.reminders import build_reminder
from app.domain.shared.language import Language
from tests.factories.events import make_event

STARTS_AT = datetime(2026, 12, 20, 22, 0, tzinfo=UTC)

LABELS = {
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
LEADS = {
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
TAPS = {
    Language.CA: "Toca per veure'n els detalls.",
    Language.ES: "Toca para ver los detalles.",
    Language.EN: "Tap to see the details.",
}

COMBINATIONS = [
    (language, category, lead_time)
    for language in Language
    for category in EventCategory
    for lead_time in LeadTime
]


@pytest.mark.parametrize(("language", "category", "lead_time"), COMBINATIONS)
def test_tg75_reminder_text_in_every_language_category_and_lead_time(
    language: Language, category: EventCategory, lead_time: LeadTime
) -> None:
    event = make_event(STARTS_AT, category=category)

    push = build_reminder(event, lead_time, language)

    assert push.title == f"{LABELS[language][category]} {LEADS[language][lead_time]}"
    assert push.body == f"{event.title} · {TAPS[language]}"


@pytest.mark.parametrize(("language", "category", "lead_time"), COMBINATIONS)
def test_tg75_reminder_data_and_channel(
    language: Language, category: EventCategory, lead_time: LeadTime
) -> None:
    event = make_event(STARTS_AT, category=category)

    push = build_reminder(event, lead_time, language)

    assert push.data == {
        "type": "event_reminder",
        "event_id": str(event.id),
        "category": category.value,
        "lead_time": lead_time.value,
    }
    assert push.android_channel_id == "event-reminders"


def test_tg75_example_title_in_catalan() -> None:
    event = make_event(STARTS_AT, category=EventCategory.METEOR_SHOWER)

    push = build_reminder(event, LeadTime.ONE_DAY, Language.CA)

    assert push.title == "Pluja de meteors d'aquí a 1 dia"


@pytest.mark.parametrize("language", list(Language))
def test_tg75_the_event_title_is_never_translated(language: Language) -> None:
    event = make_event(STARTS_AT, category=EventCategory.LUNAR).model_copy(
        update={"title": "Superlluna de desembre"}
    )

    push = build_reminder(event, LeadTime.ONE_HOUR, language)

    assert push.body.startswith("Superlluna de desembre · ")
