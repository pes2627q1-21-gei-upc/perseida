from urllib.parse import urlsplit

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class ModerationSettings(BaseSettings):
    """Client of the internal moderation service (TG-101)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        # ``MODERATION_URL=`` (empty) means "use the default".
        env_ignore_empty=True,
    )

    # Plain HTTP inside the Compose network; the service publishes no port.
    moderation_url: str = "http://moderation:8000"  # NOSONAR
    # Proposed value, not validated (vault: arquitectura/components/moderation).
    moderation_timeout_seconds: float = Field(default=10.0, gt=0)

    @field_validator("moderation_url")
    @classmethod
    def _require_http_url(cls, value: str) -> str:
        # Fails when the settings are loaded instead of on every request.
        url = urlsplit(value)
        if url.scheme not in ("http", "https") or not url.hostname:
            raise ValueError("must be an http or https URL with a host")
        return value
