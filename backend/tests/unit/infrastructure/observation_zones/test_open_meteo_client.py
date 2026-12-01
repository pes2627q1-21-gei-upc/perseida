"""OpenMeteoCloudForecastClient against a simulated Open-Meteo (respx), TG-69.

The fixtures are real answers of Open-Meteo (30/11/2026, one day of hours):
``open_meteo_two_zones.json`` for the Observatori del Montsec and the
Observatori del Garraf, ``open_meteo_one_zone.json`` for the Montsec alone
(Open-Meteo answers an object, not a list, for a single place).
"""

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from pydantic import ValidationError as SettingsError

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.location import Location
from app.infrastructure.observation_zones.config import OpenMeteoSettings
from app.infrastructure.observation_zones.open_meteo import (
    OPEN_METEO_URL,
    OpenMeteoCloudForecastClient,
)

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures"
MONTSEC = Location(latitude=42.051897, longitude=0.729644)
GARRAF = Location(latitude=41.3066, longitude=1.8383)
FIRST_HOUR = datetime(2026, 11, 30, 0, tzinfo=UTC)


def fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture
async def client() -> AsyncIterator[OpenMeteoCloudForecastClient]:
    async with httpx.AsyncClient() as http:
        yield OpenMeteoCloudForecastClient(http)


@respx.mock
async def test_tg69_c2_one_call_gives_the_forecast_of_every_place(
    client: OpenMeteoCloudForecastClient,
) -> None:
    route = respx.get(OPEN_METEO_URL).respond(json=fixture("open_meteo_two_zones.json"))

    montsec, garraf = await client.forecasts([MONTSEC, GARRAF])

    assert route.call_count == 1
    params = route.calls.last.request.url.params
    assert params["latitude"] == "42.051897,41.3066"
    assert params["longitude"] == "0.729644,1.8383"
    assert params["hourly"] == "cloud_cover"
    assert params["timezone"] == "UTC"
    assert params["forecast_days"] == "16"
    # The requested place, not the grid point Open-Meteo snaps it to.
    assert montsec.location == MONTSEC
    assert garraf.location == GARRAF
    assert len(montsec.hours) == 24
    assert montsec.hours[0].time == FIRST_HOUR
    assert montsec.cloud_cover_at(FIRST_HOUR) == 76
    assert garraf.cloud_cover_at(FIRST_HOUR) == 71


@respx.mock
async def test_tg69_c2_a_single_place_answered_as_an_object_also_works(
    client: OpenMeteoCloudForecastClient,
) -> None:
    respx.get(OPEN_METEO_URL).respond(json=fixture("open_meteo_one_zone.json"))

    (montsec,) = await client.forecasts([MONTSEC])

    assert montsec.location == MONTSEC
    assert montsec.cloud_cover_at(FIRST_HOUR) == 76


@respx.mock
async def test_tg69_c2_no_places_make_no_call(
    client: OpenMeteoCloudForecastClient,
) -> None:
    route = respx.get(OPEN_METEO_URL)

    assert await client.forecasts([]) == []
    assert route.call_count == 0


@respx.mock
async def test_tg69_c2_an_hour_without_cloud_cover_is_left_out(
    client: OpenMeteoCloudForecastClient,
) -> None:
    body = fixture("open_meteo_one_zone.json")
    body["hourly"]["cloud_cover"][0] = None
    respx.get(OPEN_METEO_URL).respond(json=body)

    (montsec,) = await client.forecasts([MONTSEC])

    assert len(montsec.hours) == 23
    assert montsec.hours[0].time == datetime(2026, 11, 30, 1, tzinfo=UTC)


@respx.mock
async def test_tg69_c4_a_forecast_with_every_cloud_cover_null_is_unavailable(
    client: OpenMeteoCloudForecastClient,
) -> None:
    # Review of PR #187: an empty forecast must not pass as a good one.
    body = fixture("open_meteo_one_zone.json")
    body["hourly"]["cloud_cover"] = [None] * len(body["hourly"]["time"])
    respx.get(OPEN_METEO_URL).respond(json=body)

    with pytest.raises(ExternalServiceError) as error:
        await client.forecasts([MONTSEC])

    assert error.value.code == WEATHER_UNAVAILABLE


def _wrong_count() -> Any:
    return fixture("open_meteo_two_zones.json")[:1]


def _not_utc() -> Any:
    body = fixture("open_meteo_one_zone.json")
    body["utc_offset_seconds"] = 3600
    return body


def _out_of_range() -> Any:
    body = fixture("open_meteo_one_zone.json")
    body["hourly"]["cloud_cover"][3] = 140
    return body


def _without_hourly() -> Any:
    body = fixture("open_meteo_one_zone.json")
    del body["hourly"]
    return body


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(500, json={"error": True, "reason": "Internal error"}),
        httpx.Response(400, json={"error": True, "reason": "Latitude must be"}),
        httpx.Response(200, text="<html>not json</html>"),
        httpx.Response(200, json={"error": True}),
        httpx.Response(200, json=_without_hourly()),
        httpx.Response(200, json=_wrong_count()),
        httpx.Response(200, json=_not_utc()),
        httpx.Response(200, json=_out_of_range()),
    ],
    ids=[
        "500",
        "400",
        "not-json",
        "error-body",
        "without-hourly",
        "one-forecast-for-two-places",
        "not-utc",
        "cloud-cover-over-100",
    ],
)
@respx.mock
async def test_tg69_c4_an_unusable_answer_is_weather_unavailable(
    client: OpenMeteoCloudForecastClient, answer: httpx.Response
) -> None:
    respx.get(OPEN_METEO_URL).mock(return_value=answer)

    with pytest.raises(ExternalServiceError) as error:
        await client.forecasts([MONTSEC, GARRAF])

    assert error.value.code == WEATHER_UNAVAILABLE


@respx.mock
async def test_tg69_c4_a_timeout_is_weather_unavailable(
    client: OpenMeteoCloudForecastClient,
) -> None:
    respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ReadTimeout("slow"))

    with pytest.raises(ExternalServiceError) as error:
        await client.forecasts([MONTSEC])

    assert error.value.code == WEATHER_UNAVAILABLE


async def _answers_after_a_second(request: httpx.Request) -> httpx.Response:
    # httpx's timeouts are per phase: a server that trickles the answer
    # passes them all. Here no phase times out at all (respx's transport).
    await asyncio.sleep(1)
    return httpx.Response(200, json=fixture("open_meteo_one_zone.json"))


@respx.mock
async def test_tg69_c4_the_whole_call_has_a_time_limit() -> None:
    # Review of PR #187: the 10 s are for the whole call, not for each phase.
    respx.get(OPEN_METEO_URL).mock(side_effect=_answers_after_a_second)

    async with httpx.AsyncClient() as http:
        client = OpenMeteoCloudForecastClient(http, timeout_seconds=0.05)
        with pytest.raises(ExternalServiceError) as error:
            await client.forecasts([MONTSEC])

    assert error.value.code == WEATHER_UNAVAILABLE


@respx.mock
async def test_tg69_c6_the_url_can_be_another_one() -> None:
    other = "https://open-meteo.example/v1/forecast"
    route = respx.get(other).respond(json=fixture("open_meteo_one_zone.json"))

    async with httpx.AsyncClient() as http:
        await OpenMeteoCloudForecastClient(http, other).forecasts([MONTSEC])

    assert route.call_count == 1


def test_tg69_c6_the_settings_default_to_open_meteo_without_any_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("OPEN_METEO_URL", raising=False)

    settings = OpenMeteoSettings(_env_file=None)

    assert (
        settings.open_meteo_url
        == OPEN_METEO_URL
        == ("https://api.open-meteo.com/v1/forecast")
    )
    assert settings.open_meteo_connect_timeout_seconds == 3
    assert settings.open_meteo_timeout_seconds == 10


def test_tg69_c6_the_url_comes_from_open_meteo_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPEN_METEO_URL", "https://open-meteo.example/v1/forecast")

    settings = OpenMeteoSettings(_env_file=None)

    assert settings.open_meteo_url == "https://open-meteo.example/v1/forecast"


@pytest.mark.parametrize(
    "url", ["http://api.open-meteo.com/v1/forecast", "ftp://x", "not a url"]
)
def test_tg69_c6_only_an_https_url_is_accepted(
    monkeypatch: pytest.MonkeyPatch, url: str
) -> None:
    monkeypatch.setenv("OPEN_METEO_URL", url)

    with pytest.raises(SettingsError):
        OpenMeteoSettings(_env_file=None)
