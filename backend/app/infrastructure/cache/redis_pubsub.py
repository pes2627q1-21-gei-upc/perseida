from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.infrastructure.cache.redis_subscriptions import (
    PUBSUB_UNAVAILABLE,
    RedisSubscriptions,
    unavailable,
)

__all__ = ["PUBSUB_UNAVAILABLE", "RedisPubSub"]

# Queue of a subscriber when the adapter is built without shared subscriptions.
_QUEUE_SIZE = 1000


class RedisPubSub:
    """``PubSub`` backed by Redis channels (the client decodes to ``str``).

    Publishing goes through the pool of ``redis``. Subscribing goes through
    ``subscriptions``, one pub/sub connection for every subscription of the
    process (issue #663): the app passes the one of its state. Without it, the
    adapter has its own (scripts and tests that only build this adapter).
    """

    def __init__(
        self, redis: Redis, subscriptions: RedisSubscriptions | None = None
    ) -> None:
        self._redis = redis
        self._subscriptions = subscriptions or RedisSubscriptions(
            redis, queue_size=_QUEUE_SIZE
        )

    async def publish(self, channel: str, message: str) -> None:
        await self.publish_counted(channel, message)

    async def publish_counted(self, channel: str, message: str) -> int:
        """Publish and return the number of subscribers at publication time."""
        try:
            return int(await self._redis.publish(channel, message))
        except RedisError as exc:
            raise unavailable(exc) from exc

    @asynccontextmanager
    async def subscribe(self, channel: str) -> AsyncIterator[AsyncIterator[str]]:
        async with self._subscriptions.subscribe(channel) as messages:
            yield messages
