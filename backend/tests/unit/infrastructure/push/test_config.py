"""TG-73 (task #447): PushSettings (FCM credentials and timeout)."""

from typing import Any

import pytest
from pydantic import SecretStr, ValidationError

from app.infrastructure.push.config import PushSettings


def settings(**values: Any) -> PushSettings:
    return PushSettings(_env_file=None, **values)


def test_tg73_defaults_have_no_credentials_and_a_10_second_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("FCM_CREDENTIALS_JSON", raising=False)
    monkeypatch.delenv("FCM_TIMEOUT_SECONDS", raising=False)

    push = settings()

    assert push.fcm_credentials_json is None
    assert push.fcm_timeout_seconds == 10


@pytest.mark.parametrize("raw", ["", "   "])
def test_tg73_empty_credentials_from_the_environment_mean_none(
    monkeypatch: pytest.MonkeyPatch, raw: str
) -> None:
    monkeypatch.setenv("FCM_CREDENTIALS_JSON", raw)

    assert settings().fcm_credentials_json is None


def test_tg73_credentials_are_read_from_the_environment_as_a_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("FCM_CREDENTIALS_JSON", '{"type": "service_account"}')

    push = settings()

    assert isinstance(push.fcm_credentials_json, SecretStr)
    assert push.fcm_credentials_json.get_secret_value() == '{"type": "service_account"}'
    assert "service_account" not in repr(push)
    assert "service_account" not in str(push)


def test_tg73_timeout_is_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("FCM_TIMEOUT_SECONDS", "2.5")

    assert settings().fcm_timeout_seconds == 2.5


@pytest.mark.parametrize("value", [0, -1, -0.5])
def test_tg73_timeout_must_be_positive(value: float) -> None:
    with pytest.raises(ValidationError):
        settings(fcm_timeout_seconds=value)
