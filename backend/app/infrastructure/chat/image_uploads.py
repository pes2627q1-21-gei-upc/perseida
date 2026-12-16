"""Who uploaded each chat photo, kept in Redis for a few hours (TG-949, ADR-0053)."""

import uuid

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.application.realtime.errors import PUBSUB_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError


class RedisChatImageUploads:
    """``chat-upload:<path>`` -> id of the uploader, with a TTL.

    Redis is only a cache (ADR-0005): a lost key means the photo is uploaded again,
    never that a message is delivered with someone else's photo.
    """

    def __init__(self, redis: Redis, ttl_seconds: int) -> None:
        if ttl_seconds < 1:
            raise ValueError("ttl must be positive")
        self._redis = redis
        self._ttl_seconds = ttl_seconds

    @staticmethod
    def _key(path: str) -> str:
        return f"chat-upload:{path}"

    async def register(self, user_id: uuid.UUID, path: str) -> None:
        try:
            await self._redis.set(self._key(path), str(user_id), ex=self._ttl_seconds)
        except RedisError as exc:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE) from exc

    async def uploaded_by(self, path: str) -> uuid.UUID | None:
        try:
            value = await self._redis.get(self._key(path))
        except RedisError as exc:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE) from exc
        return None if value is None else uuid.UUID(str(value))
