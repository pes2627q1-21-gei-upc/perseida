"""Technical data and physical explanation of an event (TG-55, ADR-0041).

Every field is optional: None means the source does not give it. A value out
of its physical range is discarded to None with a warning and never raises, so
a bad datum does not hide the rest of the sheet.
"""

import logging
import math
import uuid
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any, ClassVar, Literal, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    TypeAdapter,
    model_validator,
)
from pydantic import ValidationError as PydanticValidationError

from app.domain.events.errors import EVENT_DETAILS_CATEGORY_MISMATCH
from app.domain.events.models import EventCategory, NonBlank
from app.domain.shared.errors import ValidationError

logger = logging.getLogger(__name__)

Apsis = Literal["perigee", "apogee"]
SolarEclipseType = Literal["total", "annular", "partial", "hybrid"]

_Check = Callable[[Any], bool]


def _between(low: float, high: float) -> _Check:
    return lambda value: math.isfinite(value) and low <= value <= high


def _from_to_below(low: float, high: float) -> _Check:
    return lambda value: math.isfinite(value) and low <= value < high


def _positive(value: float) -> bool:
    return math.isfinite(value) and value > 0


def _not_negative(value: float) -> bool:
    return math.isfinite(value) and value >= 0


def _not_negative_duration(value: Any) -> bool:
    # JSON carries a duration as ISO 8601 text: parse it before comparing.
    try:
        return bool(TypeAdapter(timedelta).validate_python(value) >= timedelta(0))
    except PydanticValidationError:
        return False


def _one_of(*allowed: str) -> _Check:
    return lambda value: value in allowed


class _DiscardingData(BaseModel):
    """Base of the value objects: a field failing its check becomes None."""

    model_config = ConfigDict(frozen=True)

    _CHECKS: ClassVar[dict[str, _Check]] = {}

    @model_validator(mode="before")
    @classmethod
    def _discard_out_of_range(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        cleaned = dict(data)
        for field, is_valid in cls._CHECKS.items():
            value = cleaned.get(field)
            if value is not None and not _passes(is_valid, value):
                logger.warning(
                    "Discarded %s=%r of %s: out of range", field, value, cls.__name__
                )
                cleaned[field] = None
        return cleaned


def _passes(is_valid: _Check, value: Any) -> bool:
    try:
        return is_valid(value)
    except TypeError:
        return False


class LaunchTechnicalData(BaseModel):
    """Rocket and mission of a launch."""

    model_config = ConfigDict(frozen=True)

    rocket_name: str | None = None
    rocket_family: str | None = None
    provider: str | None = None
    status: str | None = None
    mission_type: str | None = None
    orbit: str | None = None
    pad_name: str | None = None


class LunarTechnicalData(_DiscardingData):
    """Moon figures at an instant. The magnitudes are the eclipse's."""

    _CHECKS: ClassVar[dict[str, _Check]] = {
        "illumination_pct": _between(0, 100),
        "distance_km": _positive,
        "angular_diameter_arcmin": _positive,
        "apsis": _one_of("perigee", "apogee"),
        # Negative when the Moon only crosses the penumbra: finite is enough.
        "umbral_magnitude": _between(-math.inf, math.inf),
        "penumbral_magnitude": _between(-math.inf, math.inf),
    }

    illumination_pct: float | None = None
    distance_km: float | None = None
    angular_diameter_arcmin: float | None = None
    apsis: Apsis | None = None
    # True from new to full moon (the lit part grows), False from full to new.
    waxing: bool | None = None
    eclipse_type: str | None = None
    umbral_magnitude: float | None = None
    penumbral_magnitude: float | None = None


class ActivityPeriod(BaseModel):
    """Days a meteor shower is active, both included."""

    model_config = ConfigDict(frozen=True)

    start: date
    end: date

    @model_validator(mode="after")
    def _end_not_before_start(self) -> Self:
        if self.end < self.start:
            raise ValueError("The activity period ends before it starts")
        return self


class MeteorShowerTechnicalData(_DiscardingData):
    """Meteor shower figures. Radiant in degrees (RA 0-360, Dec -90 to 90)."""

    _CHECKS: ClassVar[dict[str, _Check]] = {
        "zhr": _not_negative,
        "radiant_ra": _from_to_below(0, 360),
        "radiant_dec": _between(-90, 90),
        "entry_velocity_km_s": _positive,
        "population_index": _positive,
    }

    zhr: float | None = None
    peak: date | None = None
    period: ActivityPeriod | None = None
    radiant_constellation: str | None = None
    radiant_ra: float | None = None
    radiant_dec: float | None = None
    entry_velocity_km_s: float | None = None
    population_index: float | None = None


class SolarEclipseLocal(_DiscardingData):
    """Circumstances of a solar eclipse at one place. Obscuration is 0-1."""

    _CHECKS: ClassVar[dict[str, _Check]] = {
        "magnitude": _between(0, 2),
        "obscuration": _between(0, 1),
        "duration": _not_negative_duration,
    }

    magnitude: float | None = None
    obscuration: float | None = None
    duration: timedelta | None = None
    max_time: AwareDatetime | None = None


class SolarEclipseTechnicalData(_DiscardingData):
    """Type of a solar eclipse and, if the place is known, its local view."""

    _CHECKS: ClassVar[dict[str, _Check]] = {
        "eclipse_type": _one_of("total", "annular", "partial", "hybrid"),
    }

    eclipse_type: SolarEclipseType | None = None
    local: SolarEclipseLocal | None = None


TechnicalData = (
    LaunchTechnicalData
    | LunarTechnicalData
    | MeteorShowerTechnicalData
    | SolarEclipseTechnicalData
)

_DATA_OF: dict[EventCategory, type[BaseModel]] = {
    EventCategory.LAUNCH: LaunchTechnicalData,
    EventCategory.LUNAR: LunarTechnicalData,
    EventCategory.METEOR_SHOWER: MeteorShowerTechnicalData,
    EventCategory.SOLAR: SolarEclipseTechnicalData,
}


class Explanation(BaseModel):
    """Plain-text explanation of what happens, in one language."""

    model_config = ConfigDict(frozen=True)

    title: NonBlank
    body: NonBlank


class EventDetails(BaseModel):
    """The sheet of an event: its technical data and its explanation."""

    model_config = ConfigDict(frozen=True)

    event_id: uuid.UUID
    category: EventCategory
    technical_data: TechnicalData
    explanation: Explanation

    @model_validator(mode="after")
    def _data_matches_category(self) -> Self:
        if type(self.technical_data) is not _DATA_OF[self.category]:
            raise ValidationError(
                EVENT_DETAILS_CATEGORY_MISMATCH,
                f"Technical data does not belong to category {self.category}",
            )
        return self


__all__ = [
    "ActivityPeriod",
    "EventDetails",
    "Explanation",
    "LaunchTechnicalData",
    "LunarTechnicalData",
    "MeteorShowerTechnicalData",
    "SolarEclipseLocal",
    "SolarEclipseTechnicalData",
    "TechnicalData",
]
