"""TranslatorSettings and the translator of the APOD (TG-869)."""

from typing import Any

import httpx
import pytest
from pydantic import ValidationError

from app.infrastructure.apod.config import TranslatorSettings
from app.infrastructure.apod.dependencies import build_apod_translator
from app.infrastructure.apod.libretranslate_client import LibreTranslateClient


def settings(**values: Any) -> TranslatorSettings:
    return TranslatorSettings(_env_file=None, **values)


def test_tg869_without_a_url_there_is_no_translator() -> None:
    off = settings()

    assert off.libretranslate_url is None
    assert build_apod_translator(off, httpx.AsyncClient()) is None


def test_tg869_with_a_url_the_translator_is_libretranslate(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Plain HTTP inside the Compose network, like the moderation service.
    monkeypatch.setenv("LIBRETRANSLATE_URL", "http://libretranslate:5000")

    on = settings()

    assert on.libretranslate_url == "http://libretranslate:5000"
    assert isinstance(
        build_apod_translator(on, httpx.AsyncClient()), LibreTranslateClient
    )


@pytest.mark.parametrize(
    "url", ["ftp://libretranslate", "libretranslate:5000", "http://", "http://a b"]
)
def test_tg869_the_url_must_be_http_with_a_host(url: str) -> None:
    with pytest.raises(ValidationError):
        settings(libretranslate_url=url)


def test_tg869_the_translator_gives_up_well_before_the_app(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The app waits 10 s (frontend/src/shared/config): a slow LibreTranslate must
    # still leave time to answer in English (review of #329).
    monkeypatch.delenv("LIBRETRANSLATE_TIMEOUT_SECONDS", raising=False)

    assert settings().libretranslate_timeout_seconds == 4.0


def test_tg869_the_timeout_must_be_positive() -> None:
    with pytest.raises(ValidationError):
        settings(libretranslate_timeout_seconds=0)
