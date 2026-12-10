from urllib.parse import urlsplit

import httpx
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _is_callable_base_url(value: str) -> bool:
    """Whether the client can append the service paths to ``value`` and call it."""
    # An empty query, fragment or userinfo is falsy once parsed: look for the mark.
    if value != value.lstrip() or "?" in value or "#" in value:
        return False
    try:
        url = urlsplit(value)
        port = url.port  # Raises if it is not a number or is out of range.
        host = url.hostname or ""
        # Rejects empty and over-long labels.
        host.encode("idna")
        # What the HTTP client rejects: bad IPv4, IPv6 or punycode (on ``host``).
        _ = httpx.URL(value).host
    except ValueError, httpx.InvalidURL:
        # The messages of these exceptions may quote the URL: drop them.
        return False
    return (
        url.scheme in ("http", "https")
        and host != ""
        and " " not in host
        and "@" not in url.netloc
        and port != 0
    )


class ModerationSettings(BaseSettings):
    """Client of the internal moderation service (TG-101)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        # ``MODERATION_URL=`` (empty) means "use the default".
        env_ignore_empty=True,
        # A rejected URL may carry credentials: keep it out of the error text.
        hide_input_in_errors=True,
    )

    # Plain HTTP inside the Compose network; the service publishes no port.
    moderation_url: str = "http://moderation:8000"  # NOSONAR
    # Proposed value, not validated (vault: arquitectura/components/moderation).
    moderation_timeout_seconds: float = Field(default=10.0, gt=0, allow_inf_nan=False)
    # TG-81: off (default) approves what is queued without calling the service.
    moderation_enabled: bool = False

    @field_validator("moderation_url")
    @classmethod
    def _require_callable_url(cls, value: str) -> str:
        # Fails when the settings are loaded instead of on every request.
        if not _is_callable_base_url(value):
            raise ValueError(
                "must be an http or https URL with a usable host and port, "
                "without credentials, query or fragment"
            )
        return value
