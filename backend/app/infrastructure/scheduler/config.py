from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class SchedulerSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    scheduler_enabled: bool = True
    scheduler_timezone: str = "UTC"
    # Period of the event reminders job (TG-75).
    event_notifications_interval_seconds: int = Field(default=300, gt=0)
    # Period of the purge of the expired 24-hour stories (TG-68).
    stories_purge_interval_seconds: int = Field(default=900, gt=0)

    @field_validator("scheduler_timezone")
    @classmethod
    def _timezone_must_exist(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError(f"unknown IANA time zone: {value}") from error
        return value
