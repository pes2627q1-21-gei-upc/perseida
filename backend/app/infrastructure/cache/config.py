from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class RedisSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    redis_host: str = Field(min_length=1)
    redis_port: int = Field(gt=0, le=65535)
    # Logical database (0..15). The app uses 0; each pytest-xdist worker its own.
    redis_db: int = Field(default=0, ge=0, le=15)
    cache_default_ttl_seconds: int = Field(default=3600, gt=0)
    redis_socket_timeout_seconds: float = Field(default=2.0, gt=0)
    # Connections of the pool shared by the cache, the sessions and publishing
    # (the default of redis-py). Subscriptions do not take them (issue #663).
    redis_max_connections: int = Field(default=100, gt=0)
    # Messages a subscriber may fall behind before its connection fails alone.
    redis_pubsub_queue_size: int = Field(default=1000, gt=0)

    @property
    def redis_url(self) -> str:
        return f"redis://{self.redis_host}:{self.redis_port}/{self.redis_db}"
