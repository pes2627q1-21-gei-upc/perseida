from typing import Any

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class PushSettings(BaseSettings):
    """FCM configuration read from the environment (``FCM_*``)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Service account JSON. A SecretStr so it never shows in a repr, a log or a
    # traceback; it is only unwrapped inside ``_initialize_app``. Without it the push
    # is disabled and the API still starts.
    fcm_credentials_json: SecretStr | None = None
    fcm_timeout_seconds: float = Field(default=10.0, gt=0)

    @field_validator("fcm_credentials_json", mode="before")
    @classmethod
    def _blank_means_none(cls, value: Any) -> Any:
        if isinstance(value, str) and not value.strip():
            return None
        return value
