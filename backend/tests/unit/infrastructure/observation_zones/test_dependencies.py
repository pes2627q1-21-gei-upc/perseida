"""Wiring of the sky conditions (TG-69, review of PR #187, ADR-0017)."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast

import httpx
import pytest
import respx

from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.domain.observation_zones.models import CloudForecast, HourlyCloudCover
from app.domain.shared.location import Location
from app.infrastructure.observation_zones.config import OpenMeteoSettings
from app.infrastructure.observation_zones.dependencies import (
    build_cloud_forecast_source,
    get_sky_conditions_service,
    open_meteo_timeout,
)
from tests.fakes.cache import FakeCache
from tests.fakes.observation_zones import FakeCloudForecastSource

MONTSEC = Location(latitude=42.051897, longitude=0.729644)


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


async def test_tg69_the_service_uses_the_source_built_in_the_lifespan() -> None:
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    forecast = CloudForecast(
        location=MONTSEC,
        hours=[
            HourlyCloudCover(time=now + timedelta(hours=hour), cloud_cover=40)
            for hour in range(2)
        ],
    )
    source = FakeCloudForecastSource([forecast])
    conn = SimpleNamespace(
        app=SimpleNamespace(state=SimpleNamespace(cloud_forecast_source=source))
    )

    service = get_sky_conditions_service(cast(Any, conn), FakeCache())

    assert isinstance(service, SkyConditionsService)
    assert await service.cloud_cover([MONTSEC]) == [40]
    assert source.calls == [[MONTSEC]]
