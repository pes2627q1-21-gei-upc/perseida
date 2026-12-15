from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.shared.text import safe_https_url
from app.infrastructure.apod.nasa_client import APOD_URL
from app.infrastructure.apod.nasa_feed_client import FEED_URL


class NasaSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    nasa_api_key: SecretStr = Field(min_length=1)
    nasa_connect_timeout_seconds: float = Field(default=3.0, gt=0)
    nasa_timeout_seconds: float = Field(default=10.0, gt=0)
    # Feed first (APOD moved to science.nasa.gov); the JSON API is the fallback.
    nasa_apod_feed_url: str = FEED_URL
    nasa_apod_api_url: str = APOD_URL

    @field_validator("nasa_apod_feed_url", "nasa_apod_api_url")
    @classmethod
    def _require_https(cls, value: str) -> str:
        url = safe_https_url(value)
        if url is None:
            raise ValueError("must be an https URL")
        return url


class TranslatorSettings(BaseSettings):
    """Translator of the APOD into the language of the app (TG-869).

    Without ``LIBRETRANSLATE_URL`` there is no translator and the APOD keeps the
    NASA's English.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        # ``LIBRETRANSLATE_URL=`` (empty) means "no translator".
        env_ignore_empty=True,
        # A rejected URL may carry credentials: keep it out of the error text.
        hide_input_in_errors=True,
    )

    # Plain HTTP inside the Compose network, like the moderation service.
    libretranslate_url: str | None = None
    libretranslate_api_key: SecretStr | None = None
    # Well under the 10 s the app waits: a slow translator still leaves time to
    # answer in English (review of #329).
    libretranslate_timeout_seconds: float = Field(
        default=4.0, gt=0, allow_inf_nan=False
    )

    @field_validator("libretranslate_url")
    @classmethod
    def _require_http_host(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            url = urlsplit(value)
            host = url.hostname or ""
        except ValueError:
            raise ValueError("must be an http(s) URL with a host") from None
        if url.scheme not in ("http", "https") or not host or " " in value:
            raise ValueError("must be an http(s) URL with a host")
        return value
