from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.shared.text import safe_https_url
from app.infrastructure.asteroids.jpl_client import JPL_API_URL


class JplSettings(BaseSettings):
    """JPL's SSD API, source of the near-Earth asteroids (TG-54). No API key."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    jpl_api_url: str = JPL_API_URL
    jpl_connect_timeout_seconds: float = Field(default=3.0, gt=0)
    jpl_timeout_seconds: float = Field(default=10.0, gt=0)

    @field_validator("jpl_api_url")
    @classmethod
    def _require_https(cls, value: str) -> str:
        url = safe_https_url(value)
        if url is None:
            raise ValueError("must be an https URL")
        return url
