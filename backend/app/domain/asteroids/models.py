"""Close approaches of near-Earth asteroids and their impact risk (TG-54).

The approaches come from JPL's CNEOS Close Approach Data and the risk from
Sentry; neither is stored (ADR-0039).
"""

from datetime import datetime
from typing import Annotated, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

# Astronomical unit and mean Earth-Moon distance, in km.
AU_KM = 149_597_870.7
LUNAR_DISTANCE_KM = 384_400

Designation = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
NonNegative = Annotated[float, Field(ge=0)]


class CloseApproach(BaseModel):
    """One pass of an object near the Earth, with the distance uncertainty."""

    model_config = ConfigDict(frozen=True)

    designation: Designation
    approach_at: AwareDatetime
    distance_au: NonNegative
    distance_min_au: NonNegative
    distance_max_au: NonNegative
    velocity_km_s: NonNegative
    absolute_magnitude: float | None

    @property
    def distance_km(self) -> float:
        return self.distance_au * AU_KM

    @property
    def distance_min_km(self) -> float:
        return self.distance_min_au * AU_KM

    @property
    def distance_max_km(self) -> float:
        return self.distance_max_au * AU_KM

    @property
    def distance_lunar(self) -> float:
        return self.distance_km / LUNAR_DISTANCE_KM


class ImpactRisk(BaseModel):
    """What Sentry says of an object with a non-zero impact probability."""

    model_config = ConfigDict(frozen=True)

    designation: Designation
    impact_probability: Annotated[float, Field(ge=0, le=1)]
    palermo_cumulative: float
    palermo_max: float
    torino_max: Annotated[int, Field(ge=0, le=10)]
    potential_impacts: Annotated[int, Field(ge=0)]
    years: str
    diameter_km: NonNegative | None


class AsteroidApproach(BaseModel):
    """An approach with the risk of its object; None if Sentry lists no risk."""

    model_config = ConfigDict(frozen=True)

    approach: CloseApproach
    risk: ImpactRisk | None


def _by_date(approach: CloseApproach) -> tuple[datetime, float]:
    return approach.approach_at, approach.distance_au


def with_risks(
    approaches: list[CloseApproach], risks: list[ImpactRisk]
) -> list[AsteroidApproach]:
    """Each approach with its risk, by date and then by distance."""
    by_designation = {risk.designation: risk for risk in risks}
    return [
        AsteroidApproach(
            approach=approach, risk=by_designation.get(approach.designation)
        )
        for approach in sorted(approaches, key=_by_date)
    ]


class AsteroidDetail(BaseModel):
    """An object, its risk and its next approaches by date."""

    model_config = ConfigDict(frozen=True)

    designation: Designation
    absolute_magnitude: float | None
    risk: ImpactRisk | None
    approaches: list[CloseApproach]

    @classmethod
    def of(
        cls,
        designation: str,
        approaches: list[CloseApproach],
        risks: list[ImpactRisk],
    ) -> Self:
        ordered = sorted(approaches, key=_by_date)
        # The designation as JPL gives it back: the asked one may have spaces
        # around it, which CAD accepts but Sentry's ``des`` does not have.
        name = ordered[0].designation if ordered else designation.strip()
        risk = next((r for r in risks if r.designation == name), None)
        return cls(
            designation=name,
            absolute_magnitude=ordered[0].absolute_magnitude if ordered else None,
            risk=risk,
            approaches=ordered,
        )
