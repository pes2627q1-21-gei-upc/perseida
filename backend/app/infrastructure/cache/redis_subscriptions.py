"""One Redis pub/sub connection per process for every subscription (issue #663).

Each subscription used to take its own connection of the pool that the cache and
the sessions also use: about 25 chat users (some 4 subscriptions each) emptied
it and the REST API answered 503. Here a single connection subscribes to each
channel once, however many subscribers it has, and a reader task hands every
message to the queue of each subscriber of its channel.

A subscriber that falls ``queue_size`` messages behind fails alone, after the
messages it already has, so it never misses one without knowing (Redis does the
same with a slow subscriber, through its output buffer limit). A lost connection
fails every subscriber; the next subscription opens a new one. Decision:
ADR-0042.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Coroutine
from contextlib import asynccontextmanager
from typing import Any

from redis.asyncio import Redis
from redis.asyncio.client import PubSub as PubSubClient
from redis.exceptions import RedisError

from app.application.shared.errors import ExternalServiceError

logger = logging.getLogger(__name__)

PUBSUB_UNAVAILABLE = "PUBSUB_UNAVAILABLE"
# Default wait for Redis to confirm a subscription (the socket timeout of Redis).
_TIMEOUT_SECONDS = 2.0


def unavailable(exc: BaseException | None = None) -> ExternalServiceError:
    # The Redis message may carry internal host and port: log it, do not expose it.
    logger.warning("Redis pub/sub unavailable", exc_info=exc)
    return ExternalServiceError(PUBSUB_UNAVAILABLE)


class _Failed:
    """Put in the queue of a subscriber after its last message: it failed."""


_FAILED = _Failed()


class _Subscriber:
    def __init__(self, limit: int) -> None:
        self._limit = limit
        self.queue: asyncio.Queue[str | _Failed] = asyncio.Queue()
        self._failed = False

    def deliver(self, message: str) -> None:
        if self._failed:
            return
        if self.queue.qsize() >= self._limit:
            logger.warning("Pub/sub subscriber %d messages behind", self._limit)
            self.fail()
            return
        self.queue.put_nowait(message)

    def fail(self) -> None:
        if not self._failed:
            self._failed = True
            self.queue.put_nowait(_FAILED)


class RedisSubscriptions:
    """Every subscription of the process on one Redis pub/sub connection."""

    def __init__(
        self,
        redis: Redis,
        *,
        queue_size: int,
        timeout_seconds: float = _TIMEOUT_SECONDS,
    ) -> None:
        self._redis = redis
        self._queue_size = queue_size
        self._timeout_seconds = timeout_seconds
        # Subscribing and unsubscribing at Redis go one at a time. Leaving never
        # waits: whoever leaves may be a task being cancelled (a closing
        # WebSocket), so it only updates the bookkeeping and the work that
        # waits for Redis goes on in tasks of their own.
        self._lock = asyncio.Lock()
        self._pubsub: PubSubClient | None = None
        self._reader: asyncio.Task[None] | None = None
        self._channels: dict[str, set[_Subscriber]] = {}
        self._confirmations: dict[str, asyncio.Future[None]] = {}
        # Unsubscriptions and closings in progress (aclose waits for them).
        self._pending: set[asyncio.Task[None]] = set()

    @asynccontextmanager
    async def subscribe(self, channel: str) -> AsyncIterator[AsyncIterator[str]]:
        """Subscribed once the block is entered; leaving it unsubscribes.

        Raises:
            ExternalServiceError: ``PUBSUB_UNAVAILABLE`` if Redis fails, on
                subscribing or later, while iterating.
        """
        subscriber = _Subscriber(self._queue_size)
        await self._add(channel, subscriber)
        try:
            yield self._messages(subscriber)
        finally:
            self._remove(channel, subscriber)

    async def aclose(self) -> None:
        """Fail every subscription and give the connection back (app shutdown)."""
        async with self._lock:
            self._fail_everyone()
            self._close()
        while self._pending:
            await asyncio.gather(*self._pending, return_exceptions=True)

    @staticmethod
    async def _messages(subscriber: _Subscriber) -> AsyncIterator[str]:
        while True:
            item = await subscriber.queue.get()
            if isinstance(item, _Failed):
                raise ExternalServiceError(PUBSUB_UNAVAILABLE)
            yield item

    async def _add(self, channel: str, subscriber: _Subscriber) -> None:
        async with self._lock:
            subscribers = self._channels.get(channel)
            if subscribers:
                # Redis already sends this channel here.
                subscribers.add(subscriber)
                return
            if self._pubsub is None:
                self._pubsub = self._redis.pubsub()
            pubsub = self._pubsub
            confirmed = asyncio.get_running_loop().create_future()
            self._confirmations[channel] = confirmed
            self._channels[channel] = {subscriber}
            try:
                await pubsub.subscribe(channel)
                if self._pubsub is not pubsub:
                    # Lost while subscribing: its reader is gone, and a reader
                    # on it now would keep the next subscription from confirming.
                    raise ExternalServiceError(PUBSUB_UNAVAILABLE)
                if self._reader is None:
                    self._reader = asyncio.create_task(self._read(pubsub))
                # Active only once Redis says so: a message published right
                # after entering the block must arrive (port contract).
                async with asyncio.timeout(self._timeout_seconds):
                    await confirmed
            except asyncio.CancelledError:
                # The subscriber went away while subscribing.
                self._confirmations.pop(channel, None)
                self._close_if_lost(pubsub)  # before _remove may close it
                self._remove(channel, subscriber)
                raise
            except Exception as exc:
                # redis-py may also raise errors it does not document (an
                # AttributeError if the connection is closed while subscribing).
                # Nobody waits for this confirmation any more.
                self._confirmations.pop(channel, None)
                confirmed.cancel()
                if self._pubsub is pubsub:
                    self._fail_everyone()
                    self._close()
                else:
                    self._close_if_lost(pubsub)
                raise unavailable(exc) from exc

    def _close_if_lost(self, pubsub: PubSubClient) -> None:
        """Close again a connection lost while subscribing: the subscribe may
        have taken a connection of the pool after the reader closed it."""
        if self._pubsub is not pubsub:
            self._background(self._shut(pubsub, None))

    def _remove(self, channel: str, subscriber: _Subscriber) -> None:
        subscribers = self._channels.get(channel)
        if subscribers is None or subscriber not in subscribers:
            return  # Already failed with the connection.
        subscribers.discard(subscriber)
        if subscribers:
            return
        del self._channels[channel]
        if not self._channels:
            # Nobody listens: give the connection back until someone does.
            self._close()
        elif self._pubsub is not None:
            self._background(self._unsubscribe(self._pubsub, channel))

    async def _unsubscribe(self, pubsub: PubSubClient, channel: str) -> None:
        async with self._lock:
            if self._pubsub is not pubsub or channel in self._channels:
                return  # Closed meanwhile, or someone subscribed again.
            try:
                await pubsub.unsubscribe(channel)
            except Exception as exc:
                # As in _add: redis-py may raise an AttributeError if the
                # connection is closed while unsubscribing.
                unavailable(exc)
                if self._pubsub is pubsub:
                    self._fail_everyone()
                    self._close()

    async def _read(self, pubsub: PubSubClient) -> None:
        try:
            async for item in pubsub.listen():
                self._dispatch(item)
        except (RedisError, OSError) as exc:
            unavailable(exc)
        except Exception:
            # Not a Redis error, but the connection is as lost: nobody may hang.
            logger.exception("Redis pub/sub reader failed")
        # The connection ended without anyone closing it: it is lost.
        if self._pubsub is pubsub:
            self._reader = None
            self._fail_everyone()
            self._pubsub = None
            await _aclose(pubsub)

    def _dispatch(self, item: dict[str, Any]) -> None:
        kind, channel = item["type"], str(item["channel"])
        if kind == "message":
            for subscriber in self._channels.get(channel, ()):
                subscriber.deliver(str(item["data"]))
        elif kind == "subscribe":
            confirmed = self._confirmations.pop(channel, None)
            if confirmed is not None and not confirmed.done():
                confirmed.set_result(None)

    def _fail_everyone(self) -> None:
        for subscribers in self._channels.values():
            for subscriber in subscribers:
                subscriber.fail()
        for confirmed in self._confirmations.values():
            if not confirmed.done():
                confirmed.set_exception(ExternalServiceError(PUBSUB_UNAVAILABLE))
        self._channels.clear()
        self._confirmations.clear()

    def _close(self) -> None:
        """Forget the connection now; stop its reader and close it in a task."""
        pubsub, reader = self._pubsub, self._reader
        self._pubsub, self._reader = None, None
        if pubsub is None:
            return
        self._background(self._shut(pubsub, reader))

    def _background(self, work: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(work)
        self._pending.add(task)
        task.add_done_callback(self._pending.discard)

    @staticmethod
    async def _shut(pubsub: PubSubClient, reader: asyncio.Task[None] | None) -> None:
        if reader is not None:
            reader.cancel()
            # Whatever the reader ended with, the connection is given back.
            await asyncio.gather(reader, return_exceptions=True)
        await _aclose(pubsub)


async def _aclose(pubsub: PubSubClient) -> None:
    try:
        await pubsub.aclose()  # type: ignore[no-untyped-call]
    except Exception:
        logger.warning("Could not close the Redis pub/sub connection", exc_info=True)
