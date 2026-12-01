from typing import Protocol

from app.domain.observation_zones.models import (
    CloudForecast,
    ObservationZone,
    ZoneDistance,
    ZoneProximity,
)
from app.domain.shared.location import Location


class ObservationZoneRepository(Protocol):
    """Stored observation zones (TG-70)."""

    async def save(self, zone: ObservationZone) -> None:
        """Store a new ``zone``."""
        ...

    async def find_within(self, near: ZoneProximity) -> list[ZoneDistance]:
        """Return the zones within ``near.radius_km`` of ``near.location``, from
        the nearest to the farthest (ties by ``id``), each with its distance."""
        ...


class CloudForecastSource(Protocol):
    """Hourly cloud cover forecasts from a weather provider (TG-69)."""

    async def forecasts(self, locations: list[Location]) -> list[CloudForecast]:
        """Return the forecast of each of ``locations``, in the same order, with
        a single call to the provider.

        Raises:
            ExternalServiceError: WEATHER_UNAVAILABLE if the provider fails or
                answers something unusable.
        """
        ...
