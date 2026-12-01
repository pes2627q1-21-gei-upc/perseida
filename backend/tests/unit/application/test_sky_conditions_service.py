"""SkyConditionsService: Open-Meteo forecast, cache and fallbacks (TG-69)."""

import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.observation_zones.errors import OBSERVATION_TIME_OUT_OF_RANGE
from app.domain.observation_zones.models import CloudForecast, HourlyCloudCover
from app.domain.shared.errors import ValidationError
from app.domain.shared.location import Location
from tests.fakes.cache import FakeCache
from tests.fakes.observation_zones import (
    FakeCloudForecastSource,
    SlowCloudForecastSource,
)

NOW = datetime(2026, 12, 1, 18, 20, tzinfo=UTC)
MONTSEC = Location(latitude=42.051897, longitude=0.729644)
GARRAF = Location(latitude=41.3066, longitude=1.8383)
MONTSEC_KEY = "weather:42.051897,0.729644"
GARRAF_KEY = "weather:41.3066,1.8383"
MONTSEC_LAST_KEY = "weather:last:42.051897,0.729644"
UNAVAILABLE_KEY = "weather:unavailable"


def _forecast(place: Location, cover: int, hours: int = 15 * 24 + 6) -> CloudForecast:
    """``cover`` % every hour from the current hour of NOW, ``hours`` hours."""
    start = NOW.replace(minute=0)
    return CloudForecast(
        location=place,
        hours=[
            HourlyCloudCover(time=start + timedelta(hours=hour), cloud_cover=cover)
            for hour in range(hours)
        ],
    )


def _service(
    source: FakeCloudForecastSource, cache: FakeCache | None = None
) -> tuple[SkyConditionsService, FakeCache]:
    cache = cache or FakeCache()
    return SkyConditionsService(source, cache, clock=lambda: NOW), cache


async def test_tg69_c2_one_call_gives_the_cloud_cover_of_every_place() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10), _forecast(GARRAF, 70)])
    service, _ = _service(source)

    covers = await service.cloud_cover([MONTSEC, GARRAF], NOW + timedelta(days=2))

    assert covers == [10, 70]
    assert source.calls == [[MONTSEC, GARRAF]]


async def test_tg69_c2_without_an_instant_it_is_now() -> None:
    hour = NOW.replace(minute=0)
    forecast = CloudForecast(
        location=MONTSEC,
        hours=[
            HourlyCloudCover(time=hour, cloud_cover=25),
            HourlyCloudCover(time=hour + timedelta(hours=1), cloud_cover=90),
        ],
    )
    service, _ = _service(FakeCloudForecastSource([forecast]))

    assert await service.cloud_cover([MONTSEC]) == [25]


async def test_tg69_c2_no_places_make_no_call() -> None:
    source = FakeCloudForecastSource([])
    service, _ = _service(source)

    assert await service.cloud_cover([], NOW) == []
    assert source.calls == []


async def test_tg69_c3_a_forecast_of_less_than_an_hour_is_not_asked_again() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10), _forecast(GARRAF, 70)])
    service, cache = _service(source)

    await service.cloud_cover([MONTSEC], NOW)
    covers = await service.cloud_cover([MONTSEC, GARRAF], NOW)

    assert covers == [10, 70]
    # Only the place without a cached forecast is asked for.
    assert source.calls == [[MONTSEC], [GARRAF]]
    assert cache.ttls[MONTSEC_KEY] == 3600
    assert cache.ttls[GARRAF_KEY] == 3600


@pytest.mark.parametrize(
    ("now", "ttl"),
    [
        (datetime(2026, 12, 1, 23, 40, tzinfo=UTC), 20 * 60),
        (datetime(2026, 12, 1, 23, 0, tzinfo=UTC), 3600),
    ],
)
async def test_tg69_c5_a_fresh_forecast_does_not_outlive_midnight_utc(
    now: datetime, ttl: int
) -> None:
    # Review of PR #187: after midnight UTC Open-Meteo reaches one more day, and
    # yesterday's forecast would leave the end of the 15 days without data.
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    cache = FakeCache()
    service = SkyConditionsService(source, cache, clock=lambda: now)

    await service.cloud_cover([MONTSEC], now)

    assert cache.ttls[MONTSEC_KEY] == ttl
    assert cache.ttls[MONTSEC_LAST_KEY] == 24 * 3600


async def test_tg69_c3_an_expired_forecast_is_asked_again() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    service, cache = _service(source)

    await service.cloud_cover([MONTSEC], NOW)
    cache.expire(MONTSEC_KEY)
    await service.cloud_cover([MONTSEC], NOW)

    assert source.calls == [[MONTSEC], [MONTSEC]]


async def test_tg69_c4_if_open_meteo_fails_the_last_good_forecast_is_used() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    service, cache = _service(source)
    await service.cloud_cover([MONTSEC], NOW)
    assert cache.ttls[MONTSEC_LAST_KEY] == 24 * 3600
    cache.expire(MONTSEC_KEY)
    source.failing = True

    assert await service.cloud_cover([MONTSEC], NOW) == [10]
    assert cache.ttls[UNAVAILABLE_KEY] == 15 * 60


async def test_tg69_c4_a_forecast_without_hours_keeps_the_last_good_one() -> None:
    # Review of PR #187: an empty forecast is a failure, never saved.
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    service, cache = _service(source)
    await service.cloud_cover([MONTSEC], NOW)
    last_good = cache.values[MONTSEC_LAST_KEY]
    cache.expire(MONTSEC_KEY)
    source.forecasts_by_place[MONTSEC] = CloudForecast(location=MONTSEC, hours=[])

    assert await service.cloud_cover([MONTSEC], NOW) == [10]
    assert cache.values[MONTSEC_LAST_KEY] == last_good
    assert MONTSEC_KEY not in cache.values
    assert cache.ttls[UNAVAILABLE_KEY] == 15 * 60


async def test_tg69_c4_after_a_failure_open_meteo_waits_15_minutes() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    service, cache = _service(source)
    await service.cloud_cover([MONTSEC], NOW)
    cache.expire(MONTSEC_KEY)
    source.failing = True
    await service.cloud_cover([MONTSEC], NOW)

    await service.cloud_cover([MONTSEC], NOW)
    assert len(source.calls) == 2

    cache.expire(UNAVAILABLE_KEY)
    source.failing = False
    await service.cloud_cover([MONTSEC], NOW)
    assert len(source.calls) == 3


async def test_tg69_c4_without_a_saved_forecast_a_failure_is_unavailable() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    source.failing = True
    service, cache = _service(source)

    with pytest.raises(ExternalServiceError) as error:
        await service.cloud_cover([MONTSEC], NOW)

    assert error.value.code == WEATHER_UNAVAILABLE
    assert MONTSEC_KEY not in cache.values
    assert MONTSEC_LAST_KEY not in cache.values


async def test_tg69_c4_while_marked_unavailable_and_nothing_saved_it_fails() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    service, cache = _service(source)
    await cache.set(UNAVAILABLE_KEY, "1", 900)

    with pytest.raises(ExternalServiceError) as error:
        await service.cloud_cover([MONTSEC], NOW)

    assert error.value.code == WEATHER_UNAVAILABLE
    assert source.calls == []


async def test_tg69_c4_a_forecast_not_covering_the_instant_is_unavailable() -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10, hours=3)])
    service, _ = _service(source)

    with pytest.raises(ExternalServiceError) as error:
        await service.cloud_cover([MONTSEC], NOW + timedelta(days=3))

    assert error.value.code == WEATHER_UNAVAILABLE


@pytest.mark.parametrize(
    "at",
    [NOW.replace(minute=0) - timedelta(seconds=1), NOW + timedelta(days=15, minutes=1)],
)
async def test_tg69_c5_an_instant_out_of_range_does_not_call_open_meteo(
    at: datetime,
) -> None:
    source = FakeCloudForecastSource([_forecast(MONTSEC, 10)])
    service, _ = _service(source)

    with pytest.raises(ValidationError) as error:
        await service.cloud_cover([MONTSEC], at)

    assert error.value.code == OBSERVATION_TIME_OUT_OF_RANGE
    assert source.calls == []


async def test_tg69_c3_concurrent_requests_with_an_empty_cache_make_one_call() -> None:
    # Review of PR #187: without a shared lock, each request called Open-Meteo.
    source = SlowCloudForecastSource([_forecast(MONTSEC, 10)])
    cache = FakeCache()
    lock = asyncio.Lock()
    # One service per request, sharing the lock, as SkyConditionsServiceDep does.
    services = [
        SkyConditionsService(source, cache, clock=lambda: NOW, lock=lock)
        for _ in range(3)
    ]

    covers = await asyncio.gather(
        *(service.cloud_cover([MONTSEC], NOW) for service in services)
    )

    assert covers == [[10], [10], [10]]
    assert source.calls == [[MONTSEC]]


async def test_tg69_c4_requests_waiting_for_a_failed_call_do_not_call_again() -> None:
    source = SlowCloudForecastSource([_forecast(MONTSEC, 10)])
    source.failing = True
    cache = FakeCache()
    lock = asyncio.Lock()
    services = [
        SkyConditionsService(source, cache, clock=lambda: NOW, lock=lock)
        for _ in range(2)
    ]

    results = await asyncio.gather(
        *(service.cloud_cover([MONTSEC], NOW) for service in services),
        return_exceptions=True,
    )

    assert all(isinstance(result, ExternalServiceError) for result in results)
    assert source.calls == [[MONTSEC]]
