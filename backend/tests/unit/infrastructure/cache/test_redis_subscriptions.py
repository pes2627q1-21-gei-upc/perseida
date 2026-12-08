"""RedisSubscriptions when Redis fails to subscribe (issue #663).

The happy paths, the slow subscriber and the lost connection are tested against
a real Redis in ``tests/integration/test_redis_subscriptions.py``.
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any, cast
from unittest.mock import AsyncMock, MagicMock

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from app.application.shared.errors import ExternalServiceError
from app.infrastructure.cache.redis_pubsub import PUBSUB_UNAVAILABLE
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions


async def _silent() -> AsyncIterator[dict[str, Any]]:
    """Redis that never confirms anything."""
    await asyncio.Event().wait()
    yield {}


def _redis(subscribe: AsyncMock) -> MagicMock:
    """A Redis whose pub/sub connections are kept in ``opened``."""
    opened: list[MagicMock] = []

    def connection() -> MagicMock:
        pubsub = MagicMock()
        pubsub.subscribe = subscribe
        pubsub.unsubscribe = AsyncMock()
        pubsub.aclose = AsyncMock()
        pubsub.listen = _silent
        opened.append(pubsub)
        return pubsub

    redis = MagicMock()
    redis.pubsub.side_effect = connection
    redis.opened = opened
    return redis


async def test_tg663_a_failed_subscribe_is_unavailable_and_closes_the_connection() -> (
    None
):
    redis = _redis(AsyncMock(side_effect=RedisConnectionError("down")))
    shared = RedisSubscriptions(cast(Any, redis), queue_size=10, timeout_seconds=1)

    with pytest.raises(ExternalServiceError) as error:
        async with shared.subscribe("chat:1"):
            pass

    assert error.value.code == PUBSUB_UNAVAILABLE
    assert "down" not in error.value.message
    # The connection is closed in a task of its own: aclose waits for it.
    await shared.aclose()
    (connection,) = redis.opened
    connection.aclose.assert_awaited_once()


async def test_tg663_after_a_failed_subscribe_the_next_one_opens_a_new_connection() -> (
    None
):
    redis = _redis(AsyncMock(side_effect=RedisConnectionError("down")))
    shared = RedisSubscriptions(cast(Any, redis), queue_size=10, timeout_seconds=1)

    for _ in range(2):
        with pytest.raises(ExternalServiceError):
            async with shared.subscribe("chat:1"):
                pass

    assert redis.pubsub.call_count == 2
    await shared.aclose()


async def test_tg663_a_subscribe_redis_never_confirms_is_pubsub_unavailable() -> None:
    redis = _redis(AsyncMock())
    shared = RedisSubscriptions(cast(Any, redis), queue_size=10, timeout_seconds=0.05)

    with pytest.raises(ExternalServiceError) as error:
        async with shared.subscribe("chat:1"):
            pass

    assert error.value.code == PUBSUB_UNAVAILABLE
    await shared.aclose()


async def test_tg663_closing_without_subscriptions_does_nothing() -> None:
    redis = _redis(AsyncMock())

    await RedisSubscriptions(cast(Any, redis), queue_size=10).aclose()

    redis.pubsub.assert_not_called()


class _FakePubSub:
    """A pub/sub connection that confirms each subscribe, or drops on demand."""

    def __init__(self, *, confirm: bool = True) -> None:
        self.confirm = confirm
        self.items: asyncio.Queue[dict[str, Any] | Exception] = asyncio.Queue()
        self.unsubscribe = AsyncMock()
        self.aclose = AsyncMock()

    async def subscribe(self, channel: str) -> None:
        if self.confirm:
            self.items.put_nowait({"type": "subscribe", "channel": channel})

    async def listen(self) -> AsyncIterator[dict[str, Any]]:
        while True:
            item = await self.items.get()
            if isinstance(item, Exception):
                raise item
            yield item


def _fake_redis(*connections: _FakePubSub) -> MagicMock:
    redis = MagicMock()
    redis.pubsub.side_effect = list(connections)
    return redis


async def test_tg663_a_subscriber_cancelled_while_subscribing_leaves_nothing() -> None:
    connection = _FakePubSub(confirm=False)
    shared = RedisSubscriptions(
        cast(Any, _fake_redis(connection)), queue_size=10, timeout_seconds=5
    )

    async def subscribe() -> None:
        async with shared.subscribe("chat:1"):
            pass

    task = asyncio.create_task(subscribe())
    await asyncio.sleep(0.01)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    # Nobody listens any more: the connection is given back.
    await shared.aclose()
    connection.aclose.assert_awaited_once()


async def test_tg663_a_failed_unsubscribe_fails_the_others_and_closes_it() -> None:
    connection = _FakePubSub()
    connection.unsubscribe.side_effect = RedisConnectionError("down")
    shared = RedisSubscriptions(cast(Any, _fake_redis(connection)), queue_size=10)

    async with shared.subscribe("chat:1") as staying:
        async with shared.subscribe("chat:2"):
            pass
        # Leaving does not wait for Redis: aclose does.
        await asyncio.sleep(0.01)

        with pytest.raises(ExternalServiceError) as error:
            await anext(staying)

    assert error.value.code == PUBSUB_UNAVAILABLE
    await shared.aclose()
    connection.aclose.assert_awaited_once()


async def test_tg663_an_unexpected_unsubscribe_error_fails_the_others_and_closes() -> (
    None
):
    # Review de la PR #233: redis-py pot llancar un AttributeError si la
    # connexio es tanca mentre unsubscribe espera; no pot sortir cru de la
    # tasca de fons ni deixar els altres subscriptors sobre la connexio.
    connection = _FakePubSub()
    connection.unsubscribe.side_effect = AttributeError("credential_provider")
    shared = RedisSubscriptions(cast(Any, _fake_redis(connection)), queue_size=10)

    async with shared.subscribe("chat:1") as staying:
        async with shared.subscribe("chat:2"):
            pass
        await asyncio.sleep(0.01)

        with pytest.raises(ExternalServiceError) as error:
            await asyncio.wait_for(anext(staying), 1)

    assert error.value.code == PUBSUB_UNAVAILABLE
    await shared.aclose()
    connection.aclose.assert_awaited_once()


async def test_tg663_a_connection_lost_before_the_confirmation_is_unavailable() -> None:
    connection = _FakePubSub(confirm=False)
    connection.items.put_nowait(RedisConnectionError("down"))
    shared = RedisSubscriptions(
        cast(Any, _fake_redis(connection)), queue_size=10, timeout_seconds=5
    )

    with pytest.raises(ExternalServiceError) as error:
        async with shared.subscribe("chat:1"):
            pass

    assert error.value.code == PUBSUB_UNAVAILABLE
    await shared.aclose()


class _HeldPubSub(_FakePubSub):
    """Holds the subscribe of ``held`` until ``release`` is set; logs the order."""

    def __init__(self, held: str) -> None:
        super().__init__()
        self.held = held
        self.release = asyncio.Event()
        self.holding = asyncio.Event()
        self.log: list[str] = []
        self.aclose = AsyncMock(side_effect=lambda: self.log.append("aclose"))

    async def subscribe(self, channel: str) -> None:
        if channel == self.held:
            self.holding.set()
            await self.release.wait()
            self.log.append(f"subscribed {channel}")
        await super().subscribe(channel)


async def test_tg663_a_connection_lost_while_subscribing_spares_the_next_one() -> None:
    # Review de la PR #233: el lector cau mentre un subscribe espera Redis. La
    # subscripcio en curs falla, la connexio vella es torna a tancar (el subscribe
    # pot haver-ne agafat una del pool) i la seguent obre una connexio nova que
    # funciona: no queda cap lector sobre la vella.
    old, new = _HeldPubSub(held="chat:2"), _FakePubSub()
    shared = RedisSubscriptions(
        cast(Any, _fake_redis(old, new)), queue_size=10, timeout_seconds=1
    )

    async with shared.subscribe("chat:1"):
        pending = asyncio.create_task(_enter(shared, "chat:2"))
        await old.holding.wait()
        old.items.put_nowait(RedisConnectionError("down"))
        await asyncio.sleep(0.01)  # the reader sees the loss
        old.release.set()
        with pytest.raises(ExternalServiceError) as error:
            await pending

    assert error.value.code == PUBSUB_UNAVAILABLE
    async with shared.subscribe("chat:3") as messages:
        new.items.put_nowait({"type": "message", "channel": "chat:3", "data": "hola"})
        assert await asyncio.wait_for(anext(messages), 1) == "hola"
    await shared.aclose()
    assert old.log[-2:] == ["subscribed chat:2", "aclose"]


async def _enter(shared: RedisSubscriptions, channel: str) -> None:
    async with shared.subscribe(channel):
        pass


async def test_tg663_an_unexpected_error_on_subscribe_is_unavailable() -> None:
    # Review de la PR #233: redis-py pot llancar excepcions no previstes
    # (AttributeError si la connexio es tanca a mig subscribe).
    redis = _redis(AsyncMock(side_effect=AttributeError("credential_provider")))
    shared = RedisSubscriptions(cast(Any, redis), queue_size=10, timeout_seconds=1)

    with pytest.raises(ExternalServiceError) as error:
        await _enter(shared, "chat:1")

    assert error.value.code == PUBSUB_UNAVAILABLE
    await shared.aclose()
    (connection,) = redis.opened
    connection.aclose.assert_awaited_once()


async def test_tg663_an_unexpected_reader_error_fails_the_subscribers_and_closes() -> (
    None
):
    # Review de la PR #233: un error del lector que no sigui de Redis no pot
    # deixar els subscriptors penjats ni impedir que es tanqui la connexio.
    connection = _FakePubSub()
    shared = RedisSubscriptions(
        cast(Any, _fake_redis(connection)), queue_size=10, timeout_seconds=1
    )

    with pytest.raises(ExternalServiceError) as error:
        async with shared.subscribe("chat:1") as messages:
            connection.items.put_nowait(RuntimeError("unexpected"))
            await asyncio.wait_for(anext(messages), 1)

    assert error.value.code == PUBSUB_UNAVAILABLE
    await shared.aclose()
    connection.aclose.assert_awaited_once()


async def test_tg663_a_connection_that_fails_to_close_is_logged_not_raised(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Review de la PR #233: un error no previst en tancar no atura aclose i no
    # es perd en silenci.
    connection = _FakePubSub()
    connection.aclose.side_effect = AttributeError("credential_provider")
    shared = RedisSubscriptions(
        cast(Any, _fake_redis(connection)), queue_size=10, timeout_seconds=1
    )

    async with shared.subscribe("chat:1"):
        pass
    await shared.aclose()

    connection.aclose.assert_awaited_once()
    assert "Could not close the Redis pub/sub connection" in caplog.text
