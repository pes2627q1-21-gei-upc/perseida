from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class PostsSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    posts_write_rate_limit: int = Field(default=10, gt=0)
    posts_write_rate_limit_window_seconds: int = Field(default=60, gt=0)
    # Where the images of the posts are written (TG-96): the media_data volume, which
    # the Compose mounts at /app/media and nginx-proxy-manager serves at /media/.
    media_root: Path = Path("media")
