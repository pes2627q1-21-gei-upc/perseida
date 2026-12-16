"""Wiring of the sky conditions (TG-69, review of PR #187, ADR-0017)."""

import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
import respx

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.observation_zones.models import CloudForecast, HourlyCloudCover
from app.domain.shared.location import Location
from app.infrastructure.observation_zones.config import OpenMeteoSettings
from app.infrastructure.observation_zones.dependencies import (
    build_cloud_forecast_source,
    get_sky_conditions_service,
    open_meteo_timeout,
)
from app.infrastructure.observation_zones.open_meteo import OPEN_METEO_URL
from tests.fakes.cache import FakeCache
from tests.fakes.observation_zones import (
    FakeCloudForecastSource,
    SlowCloudForecastSource,
)

MONTSEC = Location(latitude=42.051897, longitude=0.729644)


def _conn(source: FakeCloudForecastSource) -> Any:
    """The request: the source and the lock that the lifespan leaves."""
    state = SimpleNamespace(
        cloud_forecast_source=source, sky_conditions_lock=asyncio.Lock()
    )
    return SimpleNamespace(app=SimpleNamespace(state=state))


def _forecast(cover: int) -> CloudForecast:
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    return CloudForecast(
        location=MONTSEC,
        hours=[
            HourlyCloudCover(time=now + timedelta(hours=hour), cloud_cover=cover)
            for hour in range(2)
        ],
    )


def _settings(monkeypatch: pytest.MonkeyPatch, **env: str) -> OpenMeteoSettings:
    for name in (
        "OPEN_METEO_URL",
        "OPEN_METEO_CONNECT_TIMEOUT_SECONDS",
        "OPEN_METEO_TIMEOUT_SECONDS",
    ):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    return OpenMeteoSettings(_env_file=None)


def test_tg69_c6_the_http_timeouts_are_3_s_to_connect_and_10_s_in_all(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    timeout = open_meteo_timeout(_settings(monkeypatch))

    assert timeout == httpx.Timeout(10.0, connect=3.0)


@respx.mock
async def test_tg69_c6_the_source_calls_the_configured_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    other = "https://open-meteo.example/v1/forecast"
    route = respx.get(other).respond(500)
    settings = _settings(monkeypatch, OPEN_METEO_URL=other)

    async with httpx.AsyncClient() as http:
        source = build_cloud_forecast_source(settings, http)
        with pytest.raises(Exception):  # noqa: B017 - only the URL matters here
            await source.forecasts([MONTSEC])

    assert route.call_count == 1


@respx.mock
async def test_tg69_c6_the_source_limits_the_whole_call_to_the_configured_time(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def answers_after_a_second(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(1)
        return httpx.Response(500)

    respx.get(OPEN_METEO_URL).mock(side_effect=answers_after_a_second)
    settings = _settings(monkeypatch, OPEN_METEO_TIMEOUT_SECONDS="0.05")

    async with httpx.AsyncClient() as http:
        source = build_cloud_forecast_source(settings, http)
        with pytest.raises(ExternalServiceError) as error:
            await asyncio.wait_for(source.forecasts([MONTSEC]), timeout=0.5)

    assert error.value.code == WEATHER_UNAVAILABLE


async def test_tg69_the_service_uses_the_source_built_in_the_lifespan() -> None:
    source = FakeCloudForecastSource([_forecast(40)])

    service = get_sky_conditions_service(_conn(source), FakeCache())

    assert isinstance(service, SkyConditionsService)
    assert await service.cloud_cover([MONTSEC]) == [40]
    assert source.calls == [[MONTSEC]]


async def test_tg69_c3_the_services_of_concurrent_requests_share_the_lock() -> None:
    # Review of PR #187: one Open-Meteo call for requests that arrive together.
    source = SlowCloudForecastSource([_forecast(40)])
    conn, cache = _conn(source), FakeCache()
    services = [get_sky_conditions_service(conn, cache) for _ in range(3)]

    await asyncio.gather(*(service.cloud_cover([MONTSEC]) for service in services))

    assert source.calls == [[MONTSEC]]
