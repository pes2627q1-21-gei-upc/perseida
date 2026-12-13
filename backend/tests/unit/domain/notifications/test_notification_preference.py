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
)
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.shared.errors import ValidationError

NOW = datetime(2026, 11, 30, 10, 0, tzinfo=UTC)
LATER = NOW + timedelta(hours=2)
USER_ID = uuid.uuid7()
SWITCHES = ("new_followers", "photo_votes", "daily_image", "direct_messages")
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


def test_default_has_all_categories_and_one_day() -> None:
    # TG-74: sense configuració, les 4 categories amb 1 dia d'antelació
    preference = NotificationPreference.default(USER_ID, now=NOW)

    assert preference.user_id == USER_ID
    assert set(preference.categories) == ALL_CATEGORIES
    assert len(preference.categories) == 4
    assert set(preference.lead_times) == {LeadTime.ONE_DAY}
    assert preference.created_at == NOW
    assert preference.updated_at == NOW
    assert isinstance(preference.id, uuid.UUID)
    assert preference.id.version == 7


# --- create ---------------------------------------------------------------------


def test_create_keeps_the_fields_and_sets_identity_and_dates() -> None:
    preference = _create(
        categories=[NotificationCategory.LAUNCH],
        lead_times=[LeadTime.ONE_HOUR, LeadTime.SEVEN_DAYS],
    )

    assert preference.user_id == USER_ID
    assert set(preference.categories) == {NotificationCategory.LAUNCH}
    assert set(preference.lead_times) == {LeadTime.ONE_HOUR, LeadTime.SEVEN_DAYS}
    assert preference.created_at == NOW
    assert preference.updated_at == NOW
    assert preference.id.version == 7


def test_preference_is_immutable() -> None:
    preference = _create()

    with pytest.raises(PydanticValidationError):
        preference.photo_votes = False  # type: ignore[misc]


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


# --- TG-875: a switch per kind of notice ----------------------------------------


@pytest.mark.parametrize("switch", SWITCHES)
def test_tg875_every_switch_is_on_by_default(switch: str) -> None:
    assert getattr(NotificationPreference.default(USER_ID, now=NOW), switch) is True
    assert getattr(_create(), switch) is True


@pytest.mark.parametrize("switch", SWITCHES)
def test_tg875_create_turns_off_only_the_switch_given(switch: str) -> None:
    preference = _create(**{switch: False})

    assert {name: getattr(preference, name) for name in SWITCHES} == {
        name: name != switch for name in SWITCHES
    }


def test_tg875_a_preference_has_no_place_nor_radius() -> None:
    assert {"location", "radius_km"}.isdisjoint(NotificationPreference.model_fields)


@pytest.mark.parametrize("switch", SWITCHES)
def test_tg875_replace_changes_the_switch_given(switch: str) -> None:
    replaced = _replace(_create(), **{switch: False})

    assert getattr(replaced, switch) is False


@pytest.mark.parametrize("switch", SWITCHES)
def test_tg875_replace_keeps_a_switch_that_is_not_given(switch: str) -> None:
    # An app not updated yet does not send the switches: they stay as they were.
    original = _create(**{switch: False})

    assert getattr(_replace(original), switch) is False


@pytest.mark.parametrize("switch", SWITCHES)
def test_tg875_replace_can_turn_a_switch_on_again(switch: str) -> None:
    original = _create(**{switch: False})

    assert getattr(_replace(original, **{switch: True}), switch) is True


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
    )

    assert replaced.id == original.id
    assert replaced.user_id == original.user_id
    assert replaced.created_at == NOW
    assert replaced.updated_at == LATER
    assert set(replaced.lead_times) == {LeadTime.ONE_HOUR}


def test_replace_applies_the_invariants() -> None:
    original = _create()

    with pytest.raises(ValidationError) as error:
        _replace(original, lead_times=[])

    assert error.value.code == NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED
