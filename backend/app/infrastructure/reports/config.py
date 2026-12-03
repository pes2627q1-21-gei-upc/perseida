from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class ReportsSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    reports_write_rate_limit: int = Field(default=5, gt=0)
    reports_write_rate_limit_window_seconds: int = Field(default=60, gt=0)
