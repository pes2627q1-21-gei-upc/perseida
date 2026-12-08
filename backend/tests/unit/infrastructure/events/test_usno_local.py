"""UsnoSolarEclipseLocal against a simulated USNO API (respx), TG-55.

The fixtures are real answers of ``/api/eclipses/solar/date`` (recorded on
2026-12-02): a partial view from Barcelona, a total one from Leon and the 400
USNO gives when there is no eclipse that day.
"""

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

import app.infrastructure.events.usno_local as usno_local
from app.domain.events.ports import SolarEclipseLocalCircumstances
from app.infrastructure.events.usno_local import (
    FAILURE_TTL_SECONDS,
    LOCAL_TTL_SECONDS,
    USNO_LOCAL_URL,
    UsnoSolarEclipseLocal,
)
from app.infrastructure.events.usno_rate_limit import UsnoRateLimiter
from tests.fakes.cache import FakeCache

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures"
DAY = date(2026, 8, 12)


def fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


PARTIAL = fixture("usno_solar_eclipse_local_2026-08-12.json")
TOTAL = fixture("usno_solar_eclipse_local_total_2026-08-12.json")
NO_ECLIPSE = fixture("usno_solar_eclipse_local_no_eclipse.json")
NOT_VISIBLE = fixture("usno_solar_eclipse_local_not_visible.json")


async def test_tg55_usno_rate_limit_burst_and_refill() -> None:
    limiter_type = getattr(usno_local, "UsnoRateLimiter", None)
    assert limiter_type is not None, "USNO adapters need a shared token bucket"

    now = [100.0]
    limiter = limiter_type(clock=lambda: now[0])
    burst = await asyncio.gather(*(limiter.acquire() for _ in range(6)))

    assert burst == [True, True, True, True, True, False]

    now[0] += 2
    assert await limiter.acquire()
    assert not await limiter.acquire()


@pytest.fixture
def cache() -> FakeCache:
    return FakeCache()


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient() as client:
        yield client


@pytest.fixture
def adapter(http: httpx.AsyncClient, cache: FakeCache) -> UsnoSolarEclipseLocal:
    return UsnoSolarEclipseLocal(http, cache)


def test_tg55_the_adapter_satisfies_the_port(adapter: UsnoSolarEclipseLocal) -> None:
    port: SolarEclipseLocalCircumstances = adapter
    assert port is adapter


@respx.mock
async def test_tg55_parses_a_partial_view_from_the_real_answer(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(200, json=PARTIAL)
    )

    local = await adapter.get(DAY, 41.39, 2.17)

    assert local is not None
    assert local.magnitude == 0.997
    # USNO gives "99.8%": the value object holds a 0-1 fraction.
    assert local.obscuration == pytest.approx(0.998)
    assert local.duration == timedelta(hours=1, minutes=19, seconds=49.4)
    assert local.max_time == datetime(2026, 8, 12, 18, 29, 12, 800000, tzinfo=UTC)
    request = route.calls.last.request
    assert dict(request.url.params) == {
        "date": "2026-08-12",
        "coords": "41.4,2.2",
        "height": "0",
    }


@respx.mock
async def test_tg55_parses_a_total_view_from_the_real_answer(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    respx.get(USNO_LOCAL_URL).mock(return_value=httpx.Response(200, json=TOTAL))

    local = await adapter.get(DAY, 42.5, -5.0)

    assert local is not None
    assert local.magnitude == 1.015
    assert local.obscuration == 1.0
    # The whole visible eclipse, not the totality (1m 48.5s).
    assert local.duration == timedelta(hours=1, minutes=49, seconds=2.6)
    assert local.max_time == datetime(2026, 8, 12, 18, 29, 12, tzinfo=UTC)


@respx.mock
async def test_tg55_no_eclipse_that_day_is_none_and_is_cached_long(
    adapter: UsnoSolarEclipseLocal, cache: FakeCache
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(400, json=NO_ECLIPSE)
    )

    assert await adapter.get(date(2026, 8, 13), 41.39, 2.17) is None
    assert await adapter.get(date(2026, 8, 13), 41.39, 2.17) is None

    assert route.call_count == 1
    assert set(cache.ttls.values()) == {LOCAL_TTL_SECONDS}


@respx.mock
async def test_tg55_eclipse_not_visible_is_none_and_is_cached_long(
    adapter: UsnoSolarEclipseLocal, cache: FakeCache
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(400, json=NOT_VISIBLE)
    )

    assert await adapter.get(date(2026, 8, 13), 41.39, 2.17) is None
    assert await adapter.get(date(2026, 8, 13), 41.39, 2.17) is None

    assert route.call_count == 1
    assert set(cache.ttls.values()) == {LOCAL_TTL_SECONDS}


@respx.mock
async def test_tg55_a_second_call_is_served_from_the_cache(
    adapter: UsnoSolarEclipseLocal, cache: FakeCache
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(200, json=PARTIAL)
    )

    first = await adapter.get(DAY, 41.39, 2.17)
    second = await adapter.get(DAY, 41.39, 2.17)

    assert first == second
    assert route.call_count == 1
    assert list(cache.ttls.values()) == [LOCAL_TTL_SECONDS]


@respx.mock
async def test_tg55_coordinates_are_rounded_to_one_decimal_for_key_and_request(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(200, json=PARTIAL)
    )

    await adapter.get(DAY, 41.3912, 2.1688)
    await adapter.get(DAY, 41.4, 2.2)

    assert route.call_count == 1
    assert route.calls.last.request.url.params["coords"] == "41.4,2.2"


@respx.mock
async def test_tg55_other_dates_and_places_are_other_keys(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(200, json=PARTIAL)
    )

    await adapter.get(DAY, 41.39, 2.17)
    await adapter.get(DAY, 42.5, -5.0)
    await adapter.get(date(2027, 8, 2), 41.39, 2.17)
    await adapter.get(DAY, 41.5, 2.17)

    assert route.call_count == 4


@respx.mock
async def test_tg55_concurrent_calls_for_a_key_make_a_single_http_call(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    async def slow(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(0.05)
        return httpx.Response(200, json=PARTIAL)

    route = respx.get(USNO_LOCAL_URL).mock(side_effect=slow)

    results = await asyncio.gather(*(adapter.get(DAY, 41.39, 2.17) for _ in range(10)))

    assert route.call_count == 1
    assert all(result is not None for result in results)
    assert len(set(results)) == 1


@respx.mock
async def test_tg55_concurrent_calls_for_different_keys_do_not_wait_for_each_other(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params["coords"] == "41.4,2.2":
            started.set()
            await release.wait()
        return httpx.Response(200, json=PARTIAL)

    respx.get(USNO_LOCAL_URL).mock(side_effect=handler)

    blocked = asyncio.create_task(adapter.get(DAY, 41.39, 2.17))
    await asyncio.wait_for(started.wait(), timeout=2)
    # Would hang if one lock were shared by every key.
    assert await asyncio.wait_for(adapter.get(DAY, 42.5, -5.0), timeout=2) is not None
    release.set()
    assert await blocked is not None


@respx.mock
@pytest.mark.parametrize(
    "failure",
    [
        httpx.Response(500, text="boom"),
        httpx.Response(429, text="slow down"),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"properties": {}}),
        httpx.Response(200, json={"properties": {"magnitude": "abc"}}),
        httpx.ConnectTimeout("too slow"),
        httpx.ReadTimeout("too slow"),
        httpx.ConnectError("down"),
    ],
    ids=[
        "500",
        "429",
        "not-json",
        "empty",
        "no-numbers",
        "connect-timeout",
        "read-timeout",
        "connect-error",
    ],
)
async def test_tg55_a_usno_failure_is_none_logged_and_never_raised(
    adapter: UsnoSolarEclipseLocal,
    caplog: pytest.LogCaptureFixture,
    failure: httpx.Response | Exception,
) -> None:
    route = respx.get(USNO_LOCAL_URL)
    if isinstance(failure, Exception):
        route.mock(side_effect=failure)
    else:
        route.mock(return_value=failure)

    with caplog.at_level(logging.WARNING):
        assert await adapter.get(DAY, 41.39, 2.17) is None

    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert warnings
    # The place is personal data: the log says the day and the kind of error.
    for record in caplog.records:
        text = record.getMessage() + str(record.exc_info) + str(record.args)
        assert "41." not in text
        assert "2.17" not in text
        assert "2.2" not in text
        assert "eclipse:local" not in text
    assert "2026-08-12" in warnings[0].getMessage()


@respx.mock
async def test_tg55_a_failure_is_remembered_briefly_not_as_a_circumstance(
    adapter: UsnoSolarEclipseLocal, cache: FakeCache
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(return_value=httpx.Response(503))

    assert await adapter.get(DAY, 41.39, 2.17) is None
    assert await adapter.get(DAY, 41.39, 2.17) is None

    assert route.call_count == 1
    assert list(cache.ttls.values()) == [FAILURE_TTL_SECONDS]

    for key in list(cache.values):
        cache.expire(key)
    route.mock(return_value=httpx.Response(200, json=PARTIAL))
    assert await adapter.get(DAY, 41.39, 2.17) is not None
    assert route.call_count == 2


@respx.mock
async def test_tg55_http_call_has_a_ten_second_total_timeout(
    adapter: UsnoSolarEclipseLocal,
    cache: FakeCache,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Keep the test fast while exercising the same total-timeout boundary.
    monkeypatch.setattr(usno_local, "_TOTAL_TIMEOUT_SECONDS", 1, raising=False)
    started = asyncio.Event()

    async def slow(request: httpx.Request) -> httpx.Response:
        started.set()
        await asyncio.sleep(1.5)
        return httpx.Response(200, json=PARTIAL)

    respx.get(USNO_LOCAL_URL).mock(side_effect=slow)

    assert await adapter.get(DAY, 41.39, 2.17) is None

    assert started.is_set()
    assert list(cache.ttls.values()) == [FAILURE_TTL_SECONDS]


@respx.mock
async def test_tg55_outbound_usno_limit_is_global_30_per_minute_with_burst_5(
    http: httpx.AsyncClient,
    cache: FakeCache,
) -> None:
    now = [0.0]
    limiter = UsnoRateLimiter(clock=lambda: now[0])
    adapter = UsnoSolarEclipseLocal(http, cache, rate_limiter=limiter)
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(200, json=PARTIAL)
    )

    initial = [await adapter.get(DAY, 41.0 + index * 0.1, 2.0) for index in range(7)]

    assert all(result is not None for result in initial[:5])
    assert initial[5:] == [None, None]
    assert route.call_count == 5

    now[0] += 2
    assert await adapter.get(DAY, 42.0, 2.0) is not None
    assert route.call_count == 6


@respx.mock
async def test_tg55_a_cached_value_that_no_longer_validates_is_reloaded(
    adapter: UsnoSolarEclipseLocal, cache: FakeCache
) -> None:
    route = respx.get(USNO_LOCAL_URL).mock(
        return_value=httpx.Response(200, json=PARTIAL)
    )
    await adapter.get(DAY, 41.39, 2.17)
    (key,) = cache.values
    cache.values[key] = "not json"

    assert await adapter.get(DAY, 41.39, 2.17) is not None
    assert route.call_count == 2


def test_tg55_the_ttls_are_the_documented_ones() -> None:
    assert LOCAL_TTL_SECONDS == 7 * 24 * 3600
    assert FAILURE_TTL_SECONDS == 60


async def test_tg55_a_waiter_cancelled_on_the_lock_does_not_leak_its_entry(
    adapter: UsnoSolarEclipseLocal,
) -> None:
    started = asyncio.Event()
    release = asyncio.Event()

    async def slow(request: httpx.Request) -> httpx.Response:
        started.set()
        await release.wait()
        return httpx.Response(200, json=PARTIAL)

    with respx.mock:
        respx.get(USNO_LOCAL_URL).mock(side_effect=slow)
        holder = asyncio.create_task(adapter.get(DAY, 41.39, 2.17))
        await started.wait()
        waiter = asyncio.create_task(adapter.get(DAY, 41.39, 2.17))
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        waiter.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiter
        release.set()
        assert await holder is not None

    assert adapter._locks == {}
