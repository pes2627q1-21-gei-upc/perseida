from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class StoriesSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    # Stories an author can publish per window (TG-68).
    stories_create_rate_limit: int = Field(default=10, gt=0)
    stories_create_rate_limit_window_seconds: int = Field(default=60, gt=0)
    # The same media_data volume as the posts (MEDIA_ROOT); the images of the
    # stories go to its ``stories`` folder.
    media_root: Path = Path("media")
