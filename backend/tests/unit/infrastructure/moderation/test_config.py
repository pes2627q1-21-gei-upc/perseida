"""Settings of the moderation client, TG-101 (task #514)."""

import pytest
from pydantic import ValidationError

from app.infrastructure.moderation.config import ModerationSettings

DECLARED_ENV_FILE = ModerationSettings.model_config.get("env_file")


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> None:
    # The local backend/.env must not decide the result (TG-662).
    monkeypatch.setitem(ModerationSettings.model_config, "env_file", None)
    monkeypatch.delenv("MODERATION_URL", raising=False)
    monkeypatch.delenv("MODERATION_TIMEOUT_SECONDS", raising=False)


def test_tg101_settings_default_to_the_internal_service() -> None:
    settings = ModerationSettings()

    assert settings.moderation_url == "http://moderation:8000"
    assert settings.moderation_timeout_seconds == 10.0


def test_tg101_settings_read_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MODERATION_URL", "https://moderation.test:9000/")
    monkeypatch.setenv("MODERATION_TIMEOUT_SECONDS", "2.5")

    settings = ModerationSettings()

    assert settings.moderation_url == "https://moderation.test:9000/"
    assert settings.moderation_timeout_seconds == 2.5


def test_tg101_settings_ignore_empty_variables(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MODERATION_URL", "")
    monkeypatch.setenv("MODERATION_TIMEOUT_SECONDS", "")

    settings = ModerationSettings()

    assert settings.moderation_url == "http://moderation:8000"
    assert settings.moderation_timeout_seconds == 10.0


@pytest.mark.parametrize(
    "url",
    ["moderation:8000", "moderation", "ftp://moderation:8000", "http://", "https:///x"],
)
def test_tg101_settings_reject_an_unusable_url(
    monkeypatch: pytest.MonkeyPatch, url: str
) -> None:
    monkeypatch.setenv("MODERATION_URL", url)

    with pytest.raises(ValidationError) as raised:
        ModerationSettings()

    assert [error["loc"] for error in raised.value.errors()] == [("moderation_url",)]


@pytest.mark.parametrize("timeout", ["0", "-1"])
def test_tg101_settings_reject_a_timeout_that_is_not_positive(
    monkeypatch: pytest.MonkeyPatch, timeout: str
) -> None:
    monkeypatch.setenv("MODERATION_TIMEOUT_SECONDS", timeout)

    with pytest.raises(ValidationError) as raised:
        ModerationSettings()

    assert [error["loc"] for error in raised.value.errors()] == [
        ("moderation_timeout_seconds",)
    ]


def test_tg101_settings_are_also_read_from_the_env_file() -> None:
    # The fixture removes it for each test: read the one the class declares.
    assert DECLARED_ENV_FILE == ".env"
