"""UsnoSolarEclipseLocal with the real Redis cache (TG-55)."""

import asyncio
import json
import os
import random
from collections.abc import AsyncIterator
from datetime import date, timedelta
from pathlib import Path

import httpx
import pytest
import respx
from redis.asyncio import Redis

from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.cache.redis_cache import RedisCache
from app.infrastructure.events.usno_local import (
    FAILURE_TTL_SECONDS,
    LOCAL_TTL_SECONDS,
    USNO_LOCAL_URL,
    UsnoSolarEclipseLocal,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("REDIS_HOST"),
    reason="Redis integration tests require REDIS_HOST",
)

PARTIAL = json.loads(
    (
        Path(__file__).resolve().parents[1]
        / "fixtures"
        / "usno_solar_eclipse_local_2026-08-12.json"
    ).read_text(encoding="utf-8")
)
NOT_VISIBLE = json.loads(
    (
        Path(__file__).resolve().parents[1]
        / "fixtures"
        / "usno_solar_eclipse_local_not_visible.json"
    ).read_text(encoding="utf-8")
)


@pytest.fixture
async def redis() -> AsyncIterator[Redis]:
    client = Redis.from_url(RedisSettings().redis_url, decode_responses=True)
    try:
        yield client
    finally:
        await client.aclose()


@pytest.fixture
def day() -> date:
    # A date of its own per test, so parallel runs never share a key.
    return date(2100, 1, 1) + timedelta(days=random.randrange(36000))


async def test_tg55_the_circumstances_are_cached_in_redis_for_a_week(
    redis: Redis, day: date
) -> None:
    key = f"cache:eclipse:local:{day.isoformat()}:41.4:2.2"
    async with httpx.AsyncClient() as http:
        adapter = UsnoSolarEclipseLocal(http, RedisCache(redis, 3600))
        with respx.mock:
            route = respx.get(USNO_LOCAL_URL).mock(
                return_value=httpx.Response(200, json=PARTIAL)
            )

            first = await asyncio.gather(
                *(adapter.get(day, 41.39, 2.17) for _ in range(8))
            )
            second = await adapter.get(day, 41.39, 2.17)

        assert route.call_count == 1
        assert all(result == second for result in first)
        assert second is not None
        assert second.duration == timedelta(hours=1, minutes=19, seconds=49.4)
        ttl = await redis.ttl(key)
        assert LOCAL_TTL_SECONDS - 60 < ttl <= LOCAL_TTL_SECONDS
        await redis.delete(key)


async def test_tg55_not_visible_eclipse_result_is_cached_in_redis_for_a_week(
    redis: Redis, day: date
) -> None:
    key = f"cache:eclipse:local:{day.isoformat()}:41.4:2.2"
    async with httpx.AsyncClient() as http:
        adapter = UsnoSolarEclipseLocal(http, RedisCache(redis, 3600))
        with respx.mock:
            route = respx.get(USNO_LOCAL_URL).mock(
                return_value=httpx.Response(
                    400,
                    json=NOT_VISIBLE,
                )
            )

            assert await adapter.get(day, 41.39, 2.17) is None
            assert await adapter.get(day, 41.39, 2.17) is None

        assert route.call_count == 1
        assert await redis.get(key) == "null"
        ttl = await redis.ttl(key)
        assert LOCAL_TTL_SECONDS - 60 < ttl <= LOCAL_TTL_SECONDS
        await redis.delete(key)


async def test_tg55_a_failure_is_cached_for_a_minute_and_not_as_a_value(
    redis: Redis, day: date
) -> None:
    key = f"cache:eclipse:local:{day.isoformat()}:41.4:2.2"
    async with httpx.AsyncClient() as http:
        adapter = UsnoSolarEclipseLocal(http, RedisCache(redis, 3600))
        with respx.mock:
            route = respx.get(USNO_LOCAL_URL).mock(return_value=httpx.Response(500))
            assert await adapter.get(day, 41.39, 2.17) is None
            assert await adapter.get(day, 41.39, 2.17) is None

        assert route.call_count == 1
        assert await redis.get(key) is None
        assert 0 < await redis.ttl(f"{key}:down") <= FAILURE_TTL_SECONDS
        await redis.delete(f"{key}:down")
