from typing import Self

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class E2ESettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )
    e2e_login_enabled: bool = False
    app_env: str = "local"

    @model_validator(mode="after")
    def reject_production(self) -> Self:
        if self.e2e_login_enabled and self.app_env.strip().lower() == "production":
            raise ValueError("E2E login cannot be enabled in production")
        return self
