from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, cast
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from redis.exceptions import ConnectionError as RedisConnectionError
from starlette.requests import HTTPConnection

from app.application.shared.errors import ExternalServiceError
from app.infrastructure.cache.dependencies import get_pubsub
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions


def _redis() -> MagicMock:
    redis = MagicMock()
    redis.publish = AsyncMock()
    return redis


async def test_tg147_publish_sends_to_the_channel() -> None:
    redis = _redis()

    await RedisPubSub(cast(Any, redis)).publish("chat:1", "hola")

    redis.publish.assert_awaited_once_with("chat:1", "hola")


async def test_tg147_publish_failure_is_an_external_service_error() -> None:
    redis = _redis()
    redis.publish.side_effect = RedisConnectionError("down")

    with pytest.raises(ExternalServiceError) as exc_info:
        await RedisPubSub(cast(Any, redis)).publish("chat:1", "hola")

    assert exc_info.value.code == "PUBSUB_UNAVAILABLE"
    assert "down" not in exc_info.value.message


@asynccontextmanager
async def _subscription(_channel: str) -> AsyncIterator[AsyncIterator[str]]:
    async def messages() -> AsyncIterator[str]:
        yield "hola"

    yield messages()


async def test_tg663_subscribe_goes_through_the_shared_subscriptions() -> None:
    # Issue #663: one pub/sub connection per process, not one per subscription.
    redis = _redis()
    shared = MagicMock(spec=RedisSubscriptions)
    shared.subscribe.side_effect = _subscription

    async with RedisPubSub(cast(Any, redis), shared).subscribe("chat:1") as messages:
        received = [message async for message in messages]

    assert received == ["hola"]
    shared.subscribe.assert_called_once_with("chat:1")
    redis.pubsub.assert_not_called()


def test_tg147_get_pubsub_builds_the_adapter_from_app_state() -> None:
    app = FastAPI()
    app.state.redis = _redis()
    app.state.redis_subscriptions = MagicMock(spec=RedisSubscriptions)
    conn = HTTPConnection({"type": "http", "app": app, "headers": []})

    assert isinstance(get_pubsub(conn), RedisPubSub)


async def test_tg663_get_pubsub_subscribes_through_the_subscriptions_of_the_app() -> (
    None
):
    app = FastAPI()
    app.state.redis = _redis()
    app.state.redis_subscriptions = MagicMock(spec=RedisSubscriptions)
    app.state.redis_subscriptions.subscribe.side_effect = _subscription
    conn = HTTPConnection({"type": "http", "app": app, "headers": []})

    async with get_pubsub(conn).subscribe("chat:1"):
        pass

    app.state.redis_subscriptions.subscribe.assert_called_once_with("chat:1")
