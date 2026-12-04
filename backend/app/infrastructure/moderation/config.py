"""Settings of the moderation client (TG-101). Skeleton: names only."""

from pydantic_settings import BaseSettings


class ModerationSettings(BaseSettings):
    moderation_url: str = ""
    moderation_timeout_seconds: float = 0.0
