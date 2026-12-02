import asyncio

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.observation_zones.models import (
    CloudForecast,
    ObservationZone,
    ZoneDistance,
    ZoneProximity,
)
from app.domain.shared.location import Location


class FakeCloudForecastSource:
    """In-memory ``CloudForecastSource``: one forecast per known place.

    ``calls`` records the places of each call; ``failing`` makes the next calls
    raise WEATHER_UNAVAILABLE, as the Open-Meteo adapter does.
    """

    def __init__(self, forecasts: list[CloudForecast]) -> None:
        self.forecasts_by_place = {
            forecast.location: forecast for forecast in forecasts
        }
        self.calls: list[list[Location]] = []
        self.failing = False

    async def forecasts(self, locations: list[Location]) -> list[CloudForecast]:
        self.calls.append(list(locations))
        if self.failing:
            raise ExternalServiceError(WEATHER_UNAVAILABLE, "Open-Meteo is down")
        return [self.forecasts_by_place[place] for place in locations]


class SlowCloudForecastSource(FakeCloudForecastSource):
    """Like ``FakeCloudForecastSource``, but lets other requests run while it
    answers, as a real HTTP call does."""

    async def forecasts(self, locations: list[Location]) -> list[CloudForecast]:
        self.calls.append(list(locations))
        await asyncio.sleep(0)
        if self.failing:
            raise ExternalServiceError(WEATHER_UNAVAILABLE, "Open-Meteo is down")
        return [self.forecasts_by_place[place] for place in locations]


class FakeObservationZoneRepository:
    """Read only: ``find_within`` returns ``found`` as is and ``searches``
    records each call."""

    def __init__(self, found: list[ZoneDistance]) -> None:
        self.found = found
        self.searches: list[ZoneProximity] = []

    async def save(self, zone: ObservationZone) -> None:
        raise NotImplementedError

    async def find_within(self, near: ZoneProximity) -> list[ZoneDistance]:
        self.searches.append(near)
        return list(self.found)
