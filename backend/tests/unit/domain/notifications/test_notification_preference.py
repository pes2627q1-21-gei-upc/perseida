"""NotificationPreference domain rules (TG-74, tasca #673)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.domain.notifications.errors import (
    NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED,
    NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED,
    NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED,
    NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE,
    NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE,
)
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.location import Location

NOW = datetime(2026, 11, 30, 10, 0, tzinfo=UTC)
LATER = NOW + timedelta(hours=2)
USER_ID = uuid.uuid7()
MONTSEC = Location(latitude=42.0517, longitude=0.7296)
ALL_CATEGORIES = {
    NotificationCategory.LUNAR,
    NotificationCategory.SOLAR,
    NotificationCategory.METEOR_SHOWER,
    NotificationCategory.LAUNCH,
}


def _fields(**overrides: Any) -> dict[str, Any]:
    fields: dict[str, Any] = {
        "categories": [NotificationCategory.LUNAR, NotificationCategory.SOLAR],
        "lead_times": [LeadTime.ONE_DAY],
        "location": None,
        "radius_km": None,
    }
    fields.update(overrides)
    return fields


def _create(**overrides: Any) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=USER_ID, now=NOW, **_fields(**overrides)
    )


def _replace(
    preference: NotificationPreference, **overrides: Any
) -> NotificationPreference:
    return preference.replace(now=LATER, **_fields(**overrides))


# --- enums ----------------------------------------------------------------------


def test_category_and_lead_time_values() -> None:
    # TG-74: categories lunar/solar/meteor_shower/launch; antelacions 1h/1d/7d
    assert {c.value for c in NotificationCategory} == {
        "lunar",
        "solar",
        "meteor_shower",
        "launch",
    }
    assert {t.value for t in LeadTime} == {"1h", "1d", "7d"}


# --- default --------------------------------------------------------------------


def test_default_has_all_categories_one_day_and_no_location() -> None:
    # TG-74: sense configuració, les 4 categories amb 1 dia d'antelació
    preference = NotificationPreference.default(USER_ID, now=NOW)

    assert preference.user_id == USER_ID
    assert set(preference.categories) == ALL_CATEGORIES
    assert len(preference.categories) == 4
    assert set(preference.lead_times) == {LeadTime.ONE_DAY}
    assert preference.location is None
    assert preference.radius_km is None
    assert preference.created_at == NOW
    assert preference.updated_at == NOW
    assert isinstance(preference.id, uuid.UUID)
    assert preference.id.version == 7


# --- create ---------------------------------------------------------------------


def test_create_keeps_the_fields_and_sets_identity_and_dates() -> None:
    preference = _create(
        categories=[NotificationCategory.LAUNCH],
        lead_times=[LeadTime.ONE_HOUR, LeadTime.SEVEN_DAYS],
        location=MONTSEC,
        radius_km=50,
    )

    assert preference.user_id == USER_ID
    assert set(preference.categories) == {NotificationCategory.LAUNCH}
    assert set(preference.lead_times) == {LeadTime.ONE_HOUR, LeadTime.SEVEN_DAYS}
    assert preference.location == MONTSEC
    assert preference.radius_km == 50
    assert preference.created_at == NOW
    assert preference.updated_at == NOW
    assert preference.id.version == 7


def test_preference_is_immutable() -> None:
    preference = _create()

    with pytest.raises(PydanticValidationError):
        preference.radius_km = 10  # type: ignore[misc]


# --- invariants: duplicates -----------------------------------------------------


def test_duplicate_categories_are_rejected() -> None:
    with pytest.raises(ValidationError) as error:
        _create(categories=[NotificationCategory.LUNAR, NotificationCategory.LUNAR])

    assert error.value.code == NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED


def test_duplicate_lead_times_are_rejected() -> None:
    with pytest.raises(ValidationError) as error:
        _create(lead_times=[LeadTime.ONE_DAY, LeadTime.ONE_DAY])

    assert error.value.code == NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED


# --- invariants: lead_times vs categories ---------------------------------------


def test_lead_times_required_when_there_are_categories() -> None:
    with pytest.raises(ValidationError) as error:
        _create(lead_times=[])

    assert error.value.code == NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED


def test_no_categories_is_allowed_with_lead_times() -> None:
    # TG-74: desactivar-ho tot és legal
    preference = _create(categories=[], lead_times=[LeadTime.ONE_DAY])

    assert list(preference.categories) == []


def test_no_categories_is_allowed_with_empty_lead_times() -> None:
    preference = _create(categories=[], lead_times=[])

    assert list(preference.categories) == []
    assert list(preference.lead_times) == []


# --- invariants: location and radius together -----------------------------------


def test_location_without_radius_is_rejected() -> None:
    with pytest.raises(ValidationError) as error:
        _create(location=MONTSEC, radius_km=None)

    assert error.value.code == NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE


def test_radius_without_location_is_rejected() -> None:
    with pytest.raises(ValidationError) as error:
        _create(location=None, radius_km=50)

    assert error.value.code == NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE


def test_neither_location_nor_radius_is_accepted() -> None:
    preference = _create(location=None, radius_km=None)

    assert preference.location is None
    assert preference.radius_km is None


# --- ranges ---------------------------------------------------------------------


@pytest.mark.parametrize("radius_km", [1, 20000])
def test_radius_limits_are_accepted(radius_km: int) -> None:
    assert _create(location=MONTSEC, radius_km=radius_km).radius_km == radius_km


@pytest.mark.parametrize("radius_km", [0, -1, 20001])
def test_radius_out_of_range_is_rejected(radius_km: int) -> None:
    with pytest.raises(ValidationError) as error:
        _create(location=MONTSEC, radius_km=radius_km)

    assert error.value.code == NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE


@pytest.mark.parametrize(
    ("latitude", "longitude"),
    [(-90.0, -180.0), (90.0, 180.0), (0.0, 0.0)],
)
def test_location_limits_are_accepted(latitude: float, longitude: float) -> None:
    location = Location(latitude=latitude, longitude=longitude)

    assert _create(location=location, radius_km=10).location == location


@pytest.mark.parametrize(
    ("latitude", "longitude"),
    [(-90.01, 0.0), (90.01, 0.0), (0.0, -180.01), (0.0, 180.01)],
)
def test_location_out_of_range_is_rejected(latitude: float, longitude: float) -> None:
    with pytest.raises(PydanticValidationError):
        _create(
            location={"latitude": latitude, "longitude": longitude}, radius_km=10
        )


# --- replace --------------------------------------------------------------------


def test_replace_returns_a_new_instance_and_keeps_the_original() -> None:
    original = _create()

    replaced = _replace(original, categories=[NotificationCategory.LAUNCH])

    assert replaced is not original
    assert set(original.categories) == {
        NotificationCategory.LUNAR,
        NotificationCategory.SOLAR,
    }
    assert set(replaced.categories) == {NotificationCategory.LAUNCH}


def test_replace_keeps_id_user_and_created_at_and_updates_updated_at() -> None:
    original = _create()

    replaced = _replace(
        original,
        lead_times=[LeadTime.ONE_HOUR],
        location=MONTSEC,
        radius_km=25,
    )

    assert replaced.id == original.id
    assert replaced.user_id == original.user_id
    assert replaced.created_at == NOW
    assert replaced.updated_at == LATER
    assert set(replaced.lead_times) == {LeadTime.ONE_HOUR}
    assert replaced.location == MONTSEC
    assert replaced.radius_km == 25


def test_replace_can_clear_the_location() -> None:
    original = _create(location=MONTSEC, radius_km=25)

    replaced = _replace(original, location=None, radius_km=None)

    assert replaced.location is None
    assert replaced.radius_km is None


def test_replace_applies_the_invariants() -> None:
    original = _create()

    with pytest.raises(ValidationError) as error:
        _replace(original, lead_times=[])

    assert error.value.code == NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED
    with pytest.raises(ValidationError) as error:
        _replace(original, location=MONTSEC, radius_km=None)
    assert error.value.code == NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE
    with pytest.raises(ValidationError) as error:
        _replace(original, location=MONTSEC, radius_km=0)
    assert error.value.code == NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE
