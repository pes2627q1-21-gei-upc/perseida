"""Who uploaded each chat photo, against Redis for real (TG-949, ADR-0053)."""

import os
import uuid
from collections.abc import AsyncIterator

import pytest
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.application.shared.errors import ExternalServiceError
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.chat.image_uploads import RedisChatImageUploads

pytestmark = pytest.mark.skipif(
    not os.getenv("REDIS_HOST"),
    reason="Redis integration tests require REDIS_HOST",
)

USER = uuid.uuid7()


@pytest.fixture
async def redis() -> AsyncIterator[Redis]:
    client = Redis.from_url(RedisSettings().redis_url, decode_responses=True)
    try:
        yield client
    finally:
        await client.aclose()


@pytest.fixture
def path() -> str:
    return f"chat/{uuid.uuid7()}.jpg"


async def test_the_uploader_is_found_by_the_path(redis: Redis, path: str) -> None:
    uploads = RedisChatImageUploads(redis, ttl_seconds=3600)

    await uploads.register(USER, path)

    assert await uploads.uploaded_by(path) == USER


async def test_the_key_is_chat_upload_with_the_path_and_expires(
    redis: Redis, path: str
) -> None:
    await RedisChatImageUploads(redis, ttl_seconds=3600).register(USER, path)

    assert await redis.get(f"chat-upload:{path}") == str(USER)
    assert 0 < await redis.ttl(f"chat-upload:{path}") <= 3600


async def test_an_unknown_path_has_no_uploader(redis: Redis, path: str) -> None:
    assert await RedisChatImageUploads(redis, ttl_seconds=60).uploaded_by(path) is None


async def test_an_expired_claim_is_gone(redis: Redis, path: str) -> None:
    uploads = RedisChatImageUploads(redis, ttl_seconds=3600)
    await uploads.register(USER, path)

    await redis.delete(f"chat-upload:{path}")

    assert await uploads.uploaded_by(path) is None


async def test_a_redis_that_is_down_is_an_external_service_error(path: str) -> None:
    class Down(Redis):  # type: ignore[type-arg]
        async def get(self, *args: object, **kwargs: object) -> None:
            raise RedisError("down")

        async def set(self, *args: object, **kwargs: object) -> None:
            raise RedisError("down")

    uploads = RedisChatImageUploads(Down(), ttl_seconds=60)

    with pytest.raises(ExternalServiceError):
        await uploads.register(USER, path)
    with pytest.raises(ExternalServiceError):
        await uploads.uploaded_by(path)


async def test_the_ttl_must_be_positive(redis: Redis) -> None:
    with pytest.raises(ValueError):
        RedisChatImageUploads(redis, ttl_seconds=0)
