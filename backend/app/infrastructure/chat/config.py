from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.chat.errors import MESSAGE_MAX_LENGTH


class ChatSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    chat_rate_limit_messages: int = Field(default=10, gt=0)
    chat_rate_limit_window_seconds: int = Field(default=10, gt=0)
    # Photos of the chats (TG-949): uploads per author and window, on the media_data
    # volume (MEDIA_ROOT), in its ``chat`` folder.
    chat_image_rate_limit: int = Field(default=10, gt=0)
    chat_image_rate_limit_window_seconds: int = Field(default=60, gt=0)
    # How long the uploader of a chat photo can still send it (ADR-0053): a few hours.
    chat_image_upload_ttl_seconds: int = Field(default=6 * 3600, gt=0)
    media_root: Path = Path("media")
    chat_message_max_length: int = Field(
        default=MESSAGE_MAX_LENGTH, ge=1, le=MESSAGE_MAX_LENGTH
    )
