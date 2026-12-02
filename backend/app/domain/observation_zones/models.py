"""Observation zones and the search of the ones near a point (TG-70), with
their light pollution and cloud forecast (TG-69).

and the recommendation score that ranks them (TG-71).
"""

import math
import uuid
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Annotated, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

from app.domain.observation_zones.errors import (
    OBSERVATION_TIME_OUT_OF_RANGE,
    OBSERVATION_ZONE_BORTLE_INVALID,
    OBSERVATION_ZONE_LATITUDE_INVALID,
    OBSERVATION_ZONE_LONGITUDE_INVALID,
    OBSERVATION_ZONE_RADIUS_INVALID,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.location import Location

# Without NUL: PostgreSQL rejects it in TEXT (as the event texts).
ZoneName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, pattern=r"^[^\x00]*$"),
]


def _location(latitude: float, longitude: float) -> Location:
    """A ``Location``, or a ValidationError with a stable code (criterion 4).

    The negated comparisons also reject NaN.
    """
    if not -90 <= latitude <= 90:
        raise ValidationError(
            OBSERVATION_ZONE_LATITUDE_INVALID, "Latitude out of range"
        )
    if not -180 <= longitude <= 180:
        raise ValidationError(
            OBSERVATION_ZONE_LONGITUDE_INVALID, "Longitude out of range"
        )
    return Location(latitude=latitude, longitude=longitude)


class LightPollution(StrEnum):
    """How bright the night sky of a zone is, from its Bortle class (TG-69)."""

    LOW = "low"  # Bortle 1-3
    MEDIUM = "medium"  # Bortle 4-5
    HIGH = "high"  # Bortle 6-9


class ObservationZone(BaseModel):
    """A place where to observe the sky.

    ``bortle_class`` (1 darkest, 9 brightest) is fixed per zone: the sky
    brightness changes over years, not hours (TG-69, ADR-0037).
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    name: ZoneName
    location: Location
    bortle_class: int

    @field_validator("bortle_class", mode="before")
    @classmethod
    def _check_bortle_class(cls, value: object) -> int:
        # ``type`` and not ``isinstance``: rejects True, 3.0 and "3" too.
        if type(value) is not int or not 1 <= value <= 9:
            raise ValidationError(
                OBSERVATION_ZONE_BORTLE_INVALID,
                "The Bortle class must be an integer from 1 to 9",
            )
        return value

    @property
    def light_pollution(self) -> LightPollution:
        if self.bortle_class <= 3:
            return LightPollution.LOW
        if self.bortle_class <= 5:
            return LightPollution.MEDIUM
        return LightPollution.HIGH

    @classmethod
    def create(
        cls, *, name: str, latitude: float, longitude: float, bortle_class: int
    ) -> Self:
        """Build a new zone with a UUIDv7 (ADR-0023)."""
        return cls(
            id=uuid.uuid7(),
            name=name,
            location=_location(latitude, longitude),
            bortle_class=bortle_class,
        )


class ZoneProximity(BaseModel):
    """The zones within ``radius_km`` of ``location``, measured on the Earth."""

    model_config = ConfigDict(frozen=True)

    location: Location
    radius_km: float

    @classmethod
    def create(cls, *, latitude: float, longitude: float, radius_km: float) -> Self:
        location = _location(latitude, longitude)
        # Rejects 0, negatives, NaN and infinity; no finite maximum (TG-70).
        if not (radius_km > 0 and math.isfinite(radius_km)):
            raise ValidationError(
                OBSERVATION_ZONE_RADIUS_INVALID, "Radius must be finite and over 0 km"
            )
        return cls(location=location, radius_km=radius_km)


class ZoneDistance(BaseModel):
    """A zone found by a proximity search and its distance to the point."""

    model_config = ConfigDict(frozen=True)

    zone: ObservationZone
    distance_km: float


# Open-Meteo forecasts 16 days counting today (UTC): its last hour is 23:00 UTC
# of day 15, which covers up to half an hour later (TG-69, criterion 5).
MAX_FORECAST_DAYS = 15
_HALF_HOUR = timedelta(minutes=30)
_LAST_FORECAST_HOUR = timedelta(days=MAX_FORECAST_DAYS, hours=23)


def check_observation_time(at: datetime, *, now: datetime) -> None:
    """Accept ``at`` from the start of the current hour to ``now`` + 15 days,
    but never past what the forecast covers (23:30 UTC of day 15).

    Raises:
        ValidationError: OBSERVATION_TIME_OUT_OF_RANGE, also without a time zone.
    """
    current_hour = now.replace(minute=0, second=0, microsecond=0)
    today = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    latest = min(
        now + timedelta(days=MAX_FORECAST_DAYS),
        today + _LAST_FORECAST_HOUR + _HALF_HOUR,
    )
    if at.tzinfo is None or not current_hour <= at <= latest:
        raise ValidationError(
            OBSERVATION_TIME_OUT_OF_RANGE,
            f"The instant must be from the current hour to {MAX_FORECAST_DAYS} days",
        )


class HourlyCloudCover(BaseModel):
    """Percentage of the sky covered by clouds during one hour."""

    model_config = ConfigDict(frozen=True)

    time: AwareDatetime
    cloud_cover: Annotated[int, Field(ge=0, le=100)]


class CloudForecast(BaseModel):
    """Hourly cloud cover forecast for a place (TG-69, criterion 2)."""

    model_config = ConfigDict(frozen=True)

    location: Location
    hours: list[HourlyCloudCover]

    def cloud_cover_at(self, instant: datetime) -> int | None:
        """The cloud cover of the hour nearest to ``instant``, or None if no
        hour of the forecast is within half an hour of it."""
        nearest = min(
            self.hours, key=lambda hour: abs(hour.time - instant), default=None
        )
        if nearest is None or abs(nearest.time - instant) > _HALF_HOUR:
            return None
        return nearest.cloud_cover


# Weights of the recommendation score (TG-71, decision of Manel, 30/11/2026).
CLEAR_SKY_WEIGHT = 0.50
DARKNESS_WEIGHT = 0.35
PROXIMITY_WEIGHT = 0.15


def recommendation_score(
    *, cloud_coverage: int, bortle_class: int, distance_km: float, radius_km: float
) -> int:
    """How good a zone is to observe, from 0 (worst) to 100 (best).

    Weighs the clear sky, the darkness of the Bortle class and the proximity
    within the search radius, rounded half up and kept in 0..100 (TG-71).
    """
    clear_sky = 100 - cloud_coverage
    darkness = (9 - bortle_class) / 8 * 100
    proximity = (1 - distance_km / radius_km) * 100
    score = (
        CLEAR_SKY_WEIGHT * clear_sky
        + DARKNESS_WEIGHT * darkness
        + PROXIMITY_WEIGHT * proximity
    )
    return min(100, max(0, math.floor(score + 0.5)))


class RecommendedZone(BaseModel):
    """A zone near the user with its sky conditions and score (TG-71)."""

    model_config = ConfigDict(frozen=True)

    zone: ObservationZone
    distance_km: float
    cloud_coverage: Annotated[int, Field(ge=0, le=100)]
    recommendation_score: Annotated[int, Field(ge=0, le=100)]

    @classmethod
    def of(cls, found: ZoneDistance, *, cloud_coverage: int, radius_km: float) -> Self:
        return cls(
            zone=found.zone,
            distance_km=found.distance_km,
            cloud_coverage=cloud_coverage,
            recommendation_score=recommendation_score(
                cloud_coverage=cloud_coverage,
                bortle_class=found.zone.bortle_class,
                distance_km=found.distance_km,
                radius_km=radius_km,
            ),
        )


def rank_zones(zones: list[RecommendedZone]) -> list[RecommendedZone]:
    """Best score first; ties by distance and then by ``id`` (TG-71)."""
    return sorted(
        zones,
        key=lambda item: (-item.recommendation_score, item.distance_km, item.zone.id),
    )
