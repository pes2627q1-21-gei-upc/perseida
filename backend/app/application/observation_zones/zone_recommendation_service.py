from datetime import datetime

from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.domain.observation_zones.models import (
    RecommendedZone,
    ZoneProximity,
    rank_zones,
)
from app.domain.observation_zones.ports import ObservationZoneRepository


class ZoneRecommendationService:
    """The observation zones near a place, best to observe first (TG-71)."""

    def __init__(
        self, zones: ObservationZoneRepository, sky: SkyConditionsService
    ) -> None:
        self._zones = zones
        self._sky = sky

    async def recommend(
        self, near: ZoneProximity, at: datetime | None = None
    ) -> list[RecommendedZone]:
        """The zones within ``near`` with their cloud cover at ``at`` (now if
        None) and their score, ranked; one search and at most one provider call.

        Raises:
            ValidationError: OBSERVATION_TIME_OUT_OF_RANGE, before any call,
                also when there is no zone.
            ExternalServiceError: WEATHER_UNAVAILABLE.
        """
        found = await self._zones.find_within(near)
        # Without zones the sky service still checks ``at`` and calls no one.
        covers = await self._sky.cloud_cover([item.zone.location for item in found], at)
        return rank_zones(
            [
                RecommendedZone.of(item, cloud_coverage=cover, radius_km=near.radius_km)
                for item, cover in zip(found, covers, strict=True)
            ]
        )
