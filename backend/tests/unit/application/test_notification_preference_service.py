"""NotificationPreferenceService with an in-memory fake (TG-74, tasca 675)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.application.notifications.notification_preference_service import (
    NotificationPreferenceService,
)
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.shared.location import Location
from tests.fakes.notifications import FakeNotificationPreferenceRepository

NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
LATER = NOW + timedelta(hours=3)
ME = uuid.UUID("01a1bd9a-0000-7000-8000-000000000001")
OTHER = uuid.UUID("01a1bd9a-0000-7000-8000-000000000002")
BARCELONA = Location(latitude=41.3874, longitude=2.1686)


def _service(
    repository: FakeNotificationPreferenceRepository, at: datetime = NOW
) -> NotificationPreferenceService:
    return NotificationPreferenceService(repository, now=lambda: at)


def _stored(user_id: uuid.UUID = ME) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=user_id,
        categories=[NotificationCategory.LUNAR],
        lead_times=[LeadTime.SEVEN_DAYS],
        location=BARCELONA,
        radius_km=50,
        now=NOW,
    )


async def test_tg74_get_without_a_stored_preference_returns_the_defaults() -> None:
    # TG-74: sense fila, totes les categories, 1 dia abans, sense ubicació
    repository = FakeNotificationPreferenceRepository()

    preference = await _service(repository).get(ME)

    assert preference.user_id == ME
    assert set(preference.categories) == set(NotificationCategory)
    assert preference.lead_times == (LeadTime.ONE_DAY,)
    assert preference.location is None
    assert preference.radius_km is None


async def test_tg74_get_without_a_stored_preference_saves_nothing() -> None:
    repository = FakeNotificationPreferenceRepository()

    await _service(repository).get(ME)

    assert repository.saved == []
    assert repository.preferences == {}


async def test_tg74_get_returns_the_stored_preference() -> None:
    stored = _stored()
    repository = FakeNotificationPreferenceRepository(stored)

    assert await _service(repository).get(ME) == stored
    assert repository.saved == []


async def test_tg74_get_does_not_return_the_preference_of_another_user() -> None:
    repository = FakeNotificationPreferenceRepository(_stored(OTHER))

    preference = await _service(repository).get(ME)

    assert preference.user_id == ME
    assert set(preference.categories) == set(NotificationCategory)


async def test_tg74_replace_creates_the_preference_when_there_is_none() -> None:
    repository = FakeNotificationPreferenceRepository()

    preference = await _service(repository).replace(
        ME,
        categories=[NotificationCategory.SOLAR, NotificationCategory.LAUNCH],
        lead_times=[LeadTime.ONE_HOUR],
        location=BARCELONA,
        radius_km=30,
    )

    assert preference.user_id == ME
    assert preference.categories == (
        NotificationCategory.SOLAR,
        NotificationCategory.LAUNCH,
    )
    assert preference.lead_times == (LeadTime.ONE_HOUR,)
    assert preference.location == BARCELONA
    assert preference.radius_km == 30
    assert preference.created_at == NOW
    assert preference.updated_at == NOW
    assert repository.saved == [preference]
    assert repository.preferences[ME] == preference


async def test_tg74_replace_replaces_the_existing_one_keeping_id_and_created_at() -> (
    None
):
    existing = _stored()
    repository = FakeNotificationPreferenceRepository(existing)

    preference = await _service(repository, at=LATER).replace(
        ME,
        categories=[NotificationCategory.METEOR_SHOWER],
        lead_times=[LeadTime.ONE_DAY, LeadTime.ONE_HOUR],
        location=None,
        radius_km=None,
    )

    assert preference.id == existing.id
    assert preference.user_id == ME
    assert preference.created_at == existing.created_at == NOW
    assert preference.updated_at == LATER
    # PUT semantics: nothing of the old one is merged
    assert preference.categories == (NotificationCategory.METEOR_SHOWER,)
    assert preference.lead_times == (LeadTime.ONE_DAY, LeadTime.ONE_HOUR)
    assert preference.location is None
    assert preference.radius_km is None
    assert repository.saved == [preference]
    assert repository.preferences[ME] == preference


async def test_tg74_replace_is_idempotent() -> None:
    repository = FakeNotificationPreferenceRepository()
    values: dict[str, Any] = {
        "categories": [NotificationCategory.LUNAR],
        "lead_times": [LeadTime.SEVEN_DAYS],
        "location": BARCELONA,
        "radius_km": 10,
    }

    first = await _service(repository).replace(ME, **values)
    second = await _service(repository, at=LATER).replace(ME, **values)

    assert list(repository.preferences) == [ME]
    assert second.id == first.id
    assert second.created_at == first.created_at
    assert second.model_copy(update={"updated_at": NOW}) == first
    assert repository.preferences[ME] == second


async def test_tg74_replace_accepts_no_categories_and_no_lead_times() -> None:
    # Sense categories, les notificacions queden apagades
    repository = FakeNotificationPreferenceRepository(_stored())

    preference = await _service(repository).replace(
        ME, categories=[], lead_times=[], location=None, radius_km=None
    )

    assert preference.categories == ()
    assert preference.lead_times == ()
    assert repository.preferences[ME] == preference


async def test_tg74_replace_only_touches_the_preference_of_that_user() -> None:
    other = _stored(OTHER)
    repository = FakeNotificationPreferenceRepository(other)

    await _service(repository).replace(
        ME,
        categories=[NotificationCategory.LUNAR],
        lead_times=[LeadTime.ONE_DAY],
        location=None,
        radius_km=None,
    )

    assert repository.preferences[OTHER] == other
