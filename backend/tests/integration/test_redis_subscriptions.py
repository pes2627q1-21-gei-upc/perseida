"""One Redis pub/sub connection per process for every subscription (issue #663).

Each subscription used to take its own connection of the pool it shares with the
cache and the sessions: about 25 chat users (4 subscriptions each) emptied the
pool of 100 and the REST API answered 503. ``RedisSubscriptions`` multiplexes
them on a single connection and hands each message to the queue of each
subscriber of its channel.
"""

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import AsyncExitStack, asynccontextmanager
from uuid import uuid4

import pytest
from redis.asyncio import Redis

from app.application.shared.errors import ExternalServiceError
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.cache.redis_pubsub import PUBSUB_UNAVAILABLE, RedisPubSub
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions

pytestmark = pytest.mark.skipif(
    not os.getenv("REDIS_HOST"),
    reason="Redis integration tests require REDIS_HOST",
)

WAIT = 2.0


def named_client(max_connections: int | None = None) -> Redis:
    """A client whose connections carry their own name: the tests only look at
    (and kill) theirs, never those of other workers or of the running API."""
    return Redis.from_url(
        RedisSettings().redis_url,
        decode_responses=True,
        client_name=f"test-{uuid4().hex}",
        max_connections=max_connections,
    )


@pytest.fixture
async def redis() -> AsyncIterator[Redis]:
    client = named_client()
    try:
        yield client
    finally:
        await client.aclose()


@pytest.fixture
def key() -> str:
    return f"test:{uuid4().hex}"


@pytest.fixture
async def subscriptions(redis: Redis) -> AsyncIterator[RedisSubscriptions]:
    shared = RedisSubscriptions(redis, queue_size=100)
    try:
        yield shared
    finally:
        await shared.aclose()


async def pubsub_clients(redis: Redis) -> list[dict[str, str]]:
    """Pub/sub connections of this client open in Redis."""
    name = redis.connection_pool.connection_kwargs["client_name"]
    return [
        client
        for client in await redis.client_list(_type="pubsub")
        if client.get("name") == name
    ]


async def next_message(messages: AsyncIterator[str]) -> str:
    return await asyncio.wait_for(anext(messages), timeout=WAIT)


@asynccontextmanager
async def subscribed_to(
    pubsub: RedisPubSub, channels: list[str]
) -> AsyncIterator[None]:
    """A subscription to each channel, as many WebSocket users would hold."""
    async with AsyncExitStack() as stack:
        for channel in channels:
            await stack.enter_async_context(pubsub.subscribe(channel))
        yield


async def test_tg663_every_subscription_shares_one_pubsub_connection(
    redis: Redis, subscriptions: RedisSubscriptions, key: str
) -> None:
    pubsub = RedisPubSub(redis, subscriptions)

    async with (
        pubsub.subscribe(f"{key}:a"),
        pubsub.subscribe(f"{key}:a"),
        pubsub.subscribe(f"{key}:b"),
        pubsub.subscribe(f"{key}:c"),
    ):
        assert len(await pubsub_clients(redis)) == 1


async def test_tg663_a_message_reaches_every_subscriber_of_its_channel_only(
    redis: Redis, subscriptions: RedisSubscriptions, key: str
) -> None:
    pubsub = RedisPubSub(redis, subscriptions)

    async with (
        pubsub.subscribe(f"{key}:a") as first,
        pubsub.subscribe(f"{key}:a") as second,
        pubsub.subscribe(f"{key}:b") as unrelated,
    ):
        await pubsub.publish(f"{key}:a", "hola")

        assert await next_message(first) == "hola"
        assert await next_message(second) == "hola"
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(anext(unrelated), timeout=0.3)


async def test_tg663_the_subscription_is_active_once_the_block_is_entered(
    redis: Redis, subscriptions: RedisSubscriptions, key: str
) -> None:
    pubsub = RedisPubSub(redis, subscriptions)

    async with pubsub.subscribe(key) as messages:
        # Published from another connection right away: Redis already has it.
        assert await pubsub.publish_counted(key, "ara") == 1
        assert await next_message(messages) == "ara"


async def test_tg663_leaving_keeps_the_others_of_the_channel_subscribed(
    redis: Redis, subscriptions: RedisSubscriptions, key: str
) -> None:
    pubsub = RedisPubSub(redis, subscriptions)

    async with pubsub.subscribe(key) as staying:
        async with pubsub.subscribe(key):
            pass

        await pubsub.publish(key, "encara")

        assert await next_message(staying) == "encara"


async def test_tg663_once_nobody_listens_the_connection_is_given_back(
    redis: Redis, subscriptions: RedisSubscriptions, key: str
) -> None:
    pubsub = RedisPubSub(redis, subscriptions)

    async with pubsub.subscribe(f"{key}:a"), pubsub.subscribe(f"{key}:b"):
        pass

    assert await pubsub.publish_counted(f"{key}:a", "ningú") == 0
    assert await pubsub_clients(redis) == []

    # And a new subscription opens it again.
    async with pubsub.subscribe(key) as messages:
        await pubsub.publish(key, "de nou")
        assert await next_message(messages) == "de nou"


async def test_tg663_a_subscriber_that_falls_behind_fails_alone(
    redis: Redis, key: str
) -> None:
    shared = RedisSubscriptions(redis, queue_size=2)
    pubsub = RedisPubSub(redis, shared)
    try:
        async with (
            pubsub.subscribe(key) as slow,
            pubsub.subscribe(key) as reading,
        ):
            for number in range(5):
                await pubsub.publish(key, str(number))
                # The one that reads keeps its queue empty.
                assert await next_message(reading) == str(number)

            # The slow one got its first messages, then the failure, not a gap.
            assert await next_message(slow) == "0"
            assert await next_message(slow) == "1"
            with pytest.raises(ExternalServiceError) as error:
                await next_message(slow)
            assert error.value.code == PUBSUB_UNAVAILABLE

            await pubsub.publish(key, "després")
            assert await next_message(reading) == "després"
    finally:
        await shared.aclose()


async def test_tg663_a_lost_connection_fails_every_subscriber_and_the_next_reconnects(
    redis: Redis, subscriptions: RedisSubscriptions, key: str
) -> None:
    pubsub = RedisPubSub(redis, subscriptions)

    async with (
        pubsub.subscribe(f"{key}:a") as first,
        pubsub.subscribe(f"{key}:b") as second,
    ):
        (connection,) = await pubsub_clients(redis)
        await redis.client_kill_filter(_id=connection["id"])

        for messages in (first, second):
            with pytest.raises(ExternalServiceError) as error:
                await next_message(messages)
            assert error.value.code == PUBSUB_UNAVAILABLE

    async with pubsub.subscribe(key) as messages:
        await pubsub.publish(key, "reconnectat")
        assert await next_message(messages) == "reconnectat"


async def test_tg663_many_subscriptions_leave_the_pool_for_the_rest(key: str) -> None:
    # A pool as small as the one that ran out, scaled down: 5 connections.
    small = named_client(max_connections=5)
    shared = RedisSubscriptions(small, queue_size=100)
    pubsub = RedisPubSub(small, shared)
    try:
        channels = [f"{key}:{number}" for number in range(40)]
        async with subscribed_to(pubsub, channels):
            # What the REST API does meanwhile: cache and sessions.
            await small.set(key, "viu")
            assert await small.get(key) == "viu"
            assert await pubsub.publish_counted(channels[0], "x") == 1
    finally:
        await shared.aclose()
        await small.delete(key)
        await small.aclose()


async def test_tg663_closing_ends_the_subscriptions_with_the_failure(
    redis: Redis, key: str
) -> None:
    shared = RedisSubscriptions(redis, queue_size=100)
    pubsub = RedisPubSub(redis, shared)

    async with pubsub.subscribe(key) as messages:
        await shared.aclose()

        with pytest.raises(ExternalServiceError):
            await next_message(messages)
