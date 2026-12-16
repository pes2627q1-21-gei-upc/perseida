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
    monkeypatch.delenv("MODERATION_ENABLED", raising=False)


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


@pytest.mark.parametrize(
    "url",
    [
        # Port that is out of range or not a number.
        "http://moderation:65536",
        "http://127.0.0.1:99999",
        "http://moderation:-1",
        "http://moderation:0",
        "http://moderation:abc",
        # Host that the HTTP client cannot use.
        "http://xn--",
        "http://xn--:8000",
        "http://999.999.999.999",
        "http://mod eration",
        "http://a..b",
        f"http://{'a' * 64}:8000",  # A label holds 63 characters at most.
        " http://moderation:8000",
        # The paths of the service are appended to the URL.
        "http://moderation:8000?x=1",
        "http://moderation:8000/?x=1",
        "http://moderation:8000#fragment",
        "http://moderation:8000?",
        "http://moderation:8000#",
        # The internal service takes no credentials.
        "http://user@moderation:8000",
        "http://user:synthetic@moderation:8000",
        "http://@moderation",
        "http://:@moderation",
    ],
)
def test_tg101_settings_reject_a_url_that_cannot_be_called(
    monkeypatch: pytest.MonkeyPatch, url: str
) -> None:
    monkeypatch.setenv("MODERATION_URL", url)

    with pytest.raises(ValidationError) as raised:
        ModerationSettings()

    assert [error["loc"] for error in raised.value.errors()] == [("moderation_url",)]


@pytest.mark.parametrize(
    "url",
    [
        "https://moderation",
        "http://moderation:1",
        "http://127.0.0.1",
        "http://127.0.0.1:65535",
        "http://[::1]",
        "http://[::1]:8000",
        "http://moderation:8000/api/",
        "http://moderation:",
        "http://mod_eration",
        f"http://{'a' * 63}:8000",
    ],
)
def test_tg101_settings_keep_a_valid_url(
    monkeypatch: pytest.MonkeyPatch, url: str
) -> None:
    monkeypatch.setenv("MODERATION_URL", url)

    settings = ModerationSettings()

    assert settings.moderation_url == url


@pytest.mark.parametrize("timeout", ["inf", "Infinity", "1e309", "nan"])
def test_tg101_settings_reject_a_timeout_that_is_not_finite(
    monkeypatch: pytest.MonkeyPatch, timeout: str
) -> None:
    monkeypatch.setenv("MODERATION_TIMEOUT_SECONDS", timeout)

    with pytest.raises(ValidationError) as raised:
        ModerationSettings()

    assert [error["loc"] for error in raised.value.errors()] == [
        ("moderation_timeout_seconds",)
    ]


def test_tg101_settings_accept_a_very_long_finite_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MODERATION_TIMEOUT_SECONDS", "1e12")

    settings = ModerationSettings()

    assert settings.moderation_timeout_seconds == 1e12


def test_tg101_settings_error_does_not_quote_the_rejected_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    password = "synthetic-password"
    url = f"ftp://user:{password}@moderation:8000"
    monkeypatch.setenv("MODERATION_URL", url)

    with pytest.raises(ValidationError) as raised:
        ModerationSettings()

    message = str(raised.value)
    assert url not in message
    assert password not in message


def test_tg81_moderation_is_off_by_default() -> None:
    # TG-81 criteri 4: with it off the worker approves without calling the service.
    assert ModerationSettings().moderation_enabled is False


@pytest.mark.parametrize(("value", "expected"), [("true", True), ("false", False)])
def test_tg81_moderation_enabled_reads_the_environment(
    monkeypatch: pytest.MonkeyPatch, value: str, expected: bool
) -> None:
    # TG-81 criteris 4, 5 i 6: MODERATION_ENABLED=true turns the service on.
    monkeypatch.setenv("MODERATION_ENABLED", value)

    assert ModerationSettings().moderation_enabled is expected
