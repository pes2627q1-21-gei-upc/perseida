"""TG-73 (task #440): the device registration of the push notifications."""

import uuid

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.devices.errors import TOKEN_MAX_LENGTH, VALIDATION_ERROR
from app.domain.devices.models import (
    DeviceRegistration,
    Platform,
    PushNotification,
    PushResult,
)
from app.domain.shared.errors import ValidationError

USER = uuid.uuid7()


def test_limit_code_and_enums_are_fixed() -> None:
    # TG-73 criteri 1: valors estables
    assert TOKEN_MAX_LENGTH == 4096
    assert VALIDATION_ERROR == "VALIDATION_ERROR"
    assert Platform.ANDROID.value == "android"
    assert Platform.IOS.value == "ios"
    assert {r.name for r in PushResult} == {
        "SENT",
        "INVALID_TOKEN",
        "TRANSIENT_ERROR",
    }


def test_create_sets_ids_and_equal_timestamps() -> None:
    # TG-73 criteri 1: registre d'un dispositiu
    device = DeviceRegistration.create(USER, "tok-123", Platform.ANDROID)

    assert device.user_id == USER
    assert device.token == "tok-123"
    assert device.platform is Platform.ANDROID
    assert isinstance(device.id, uuid.UUID)
    assert device.created_at == device.updated_at


def test_platform_is_accepted_as_string() -> None:
    # TG-73 criteri 1: el cos de l'API envia "ios" / "android"
    assert DeviceRegistration.create(USER, "t", "ios").platform is Platform.IOS


def test_token_is_trimmed() -> None:
    # TG-73 criteri 1
    assert DeviceRegistration.create(USER, "  tok  ", Platform.IOS).token == "tok"


@pytest.mark.parametrize("token", ["", "   ", "\n\t"])
def test_empty_token_is_rejected(token: str) -> None:
    # TG-73 criteri 1: token buit -> VALIDATION_ERROR
    with pytest.raises(ValidationError) as error:
        DeviceRegistration.create(USER, token, Platform.ANDROID)
    assert error.value.code == VALIDATION_ERROR


def test_token_of_max_length_is_accepted_and_longer_rejected() -> None:
    # TG-73 criteri 1: límit de 4096 caràcters
    ok = DeviceRegistration.create(USER, "a" * TOKEN_MAX_LENGTH, Platform.ANDROID)
    assert len(ok.token) == TOKEN_MAX_LENGTH
    with pytest.raises(ValidationError) as error:
        DeviceRegistration.create(USER, "a" * (TOKEN_MAX_LENGTH + 1), Platform.ANDROID)
    assert error.value.code == VALIDATION_ERROR


@pytest.mark.parametrize("platform", ["windows", "", "ANDROID"])
def test_unknown_platform_is_rejected(platform: str) -> None:
    # TG-73 criteri 1: plataforma desconeguda -> VALIDATION_ERROR de domini
    with pytest.raises(ValidationError) as error:
        DeviceRegistration.create(USER, "tok", platform)
    assert error.value.code == VALIDATION_ERROR


def test_masked_token_keeps_only_the_last_six_characters() -> None:
    # TG-73 criteri 9: el token mai als logs complet
    device = DeviceRegistration.create(USER, "abcdefghijkl", Platform.IOS)

    assert device.masked_token.endswith("ghijkl")
    assert "abcdef" not in device.masked_token


def test_masked_token_of_a_short_token_does_not_leak_it() -> None:
    # TG-73 criteri 9
    device = DeviceRegistration.create(USER, "abc", Platform.IOS)

    assert device.masked_token != "abc"


def test_push_notification_carries_title_body_and_data() -> None:
    # TG-73 criteri 3
    notification = PushNotification(title="t", body="b", data={"k": "v"})

    assert (notification.title, notification.body, notification.data) == (
        "t",
        "b",
        {"k": "v"},
    )


@given(st.text(min_size=1, max_size=200).filter(lambda s: s.strip()))
def test_property_token_is_always_stripped_and_nonempty(token: str) -> None:
    # TG-73 criteri 1: propietat de la neteja
    device = DeviceRegistration.create(USER, f" {token} ", Platform.ANDROID)

    assert device.token == device.token.strip()
    assert device.token != ""


def test_tg75_push_notification_has_no_android_channel_by_default() -> None:
    # TG-75: the channel is optional; only the reminders set it
    push = PushNotification(title="t", body="b")

    assert push.android_channel_id is None
    assert (
        PushNotification(
            title="t", body="b", android_channel_id="event-reminders"
        ).android_channel_id
        == "event-reminders"
    )
