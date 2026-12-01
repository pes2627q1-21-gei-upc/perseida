"""Hourly cloud cover forecasts from Open-Meteo (TG-69, ADR-0037).

Open-Meteo needs no API key and forecasts many places in a single call: the
latitudes and longitudes go comma separated, and the answer is a list (an
object for a single place).
"""

import asyncio
import logging
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import BaseModel

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.observation_zones.models import CloudForecast, HourlyCloudCover
from app.domain.shared.location import Location

logger = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
# Open-Meteo's maximum: today and the next 15 days (TG-69, criterion 5).
_FORECAST_DAYS = 16
# The whole call, connection included (OPEN_METEO_TIMEOUT_SECONDS).
_TIMEOUT_SECONDS = 10.0


class _Hourly(BaseModel):
    time: list[datetime]
    cloud_cover: list[int | None]


class _Forecast(BaseModel):
    """Fields of an Open-Meteo forecast that Perseida reads."""

    utc_offset_seconds: int
    hourly: _Hourly


def _unavailable(reason: str) -> ExternalServiceError:
    logger.warning("Open-Meteo unusable: %s", reason)
    return ExternalServiceError(
        WEATHER_UNAVAILABLE, "The weather forecast is unavailable"
    )


def _to_domain(location: Location, forecast: _Forecast) -> CloudForecast:
    if forecast.utc_offset_seconds != 0:
        raise ValueError("the hours are not in UTC")
    hourly = forecast.hourly
    if len(hourly.time) != len(hourly.cloud_cover):
        raise ValueError("as many hours as cloud covers are expected")
    hours = [
        # ``timezone=UTC``: the times come without an offset.
        HourlyCloudCover(time=time.replace(tzinfo=UTC), cloud_cover=cover)
        for time, cover in zip(hourly.time, hourly.cloud_cover, strict=True)
        if cover is not None
    ]
    if not hours:
        raise ValueError("no hour has a cloud cover")
    return CloudForecast(location=location, hours=hours)


class OpenMeteoCloudForecastClient:
    """CloudForecastSource over Open-Meteo. No retries: the service caches the
    last good forecast and spaces the calls after a failure."""

    def __init__(
        self,
        http: httpx.AsyncClient,
        url: str = OPEN_METEO_URL,
        timeout_seconds: float = _TIMEOUT_SECONDS,
    ) -> None:
        self._http = http
        self._url = url
        self._timeout_seconds = timeout_seconds

    async def forecasts(self, locations: list[Location]) -> list[CloudForecast]:
        if not locations:
            return []
        params: dict[str, str | int] = {
            "latitude": ",".join(str(place.latitude) for place in locations),
            "longitude": ",".join(str(place.longitude) for place in locations),
            "hourly": "cloud_cover",
            "forecast_days": _FORECAST_DAYS,
            "timezone": "UTC",
        }
        try:
            # httpx's timeouts apply to each phase (connect, each read...), so a
            # slow trickle could exceed them; this bounds the whole call.
            async with asyncio.timeout(self._timeout_seconds):
                response = await self._http.get(self._url, params=params)
            response.raise_for_status()
            body: Any = response.json()
            answers = body if isinstance(body, list) else [body]
            if len(answers) != len(locations):
                raise ValueError(
                    f"{len(answers)} forecasts for {len(locations)} places"
                )
            return [
                _to_domain(place, _Forecast.model_validate(answer))
                for place, answer in zip(locations, answers, strict=True)
            ]
        except (httpx.HTTPError, TimeoutError, ValueError) as error:
            # Pydantic's ValidationError and JSONDecodeError are ValueErrors.
            raise _unavailable(repr(error)) from error
