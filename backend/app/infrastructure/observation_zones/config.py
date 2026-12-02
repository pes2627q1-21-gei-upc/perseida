from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.shared.text import safe_https_url
from app.infrastructure.observation_zones.open_meteo import OPEN_METEO_URL


class OpenMeteoSettings(BaseSettings):
    """Weather provider of the observation zones (TG-69). No API key."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    open_meteo_url: str = OPEN_METEO_URL
    open_meteo_connect_timeout_seconds: float = Field(default=3.0, gt=0)
    open_meteo_timeout_seconds: float = Field(default=10.0, gt=0)

    @field_validator("open_meteo_url")
    @classmethod
    def _require_https(cls, value: str) -> str:
        url = safe_https_url(value)
        if url is None:
            raise ValueError("must be an https URL")
        return url
