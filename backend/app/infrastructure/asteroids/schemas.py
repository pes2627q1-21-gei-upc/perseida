"""Response bodies of ``/api/asteroids`` (TG-54)."""

from typing import Any, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.domain.asteroids.models import (
    AsteroidApproach,
    AsteroidDetail,
    CloseApproach,
    ImpactRisk,
)


class ImpactRiskResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    impact_probability: float = Field(
        ..., ge=0, le=1, description="Probabilitat acumulada d'impacte (Sentry)"
    )
    palermo_cumulative: float = Field(..., description="Escala de Palerm acumulada")
    palermo_max: float = Field(..., description="Escala de Palerm màxima")
    torino_max: int = Field(..., ge=0, le=10, description="Escala de Torí màxima")
    potential_impacts: int = Field(
        ..., ge=0, description="Nombre d'impactes possibles calculats"
    )
    years: str = Field(
        ..., description="Anys dels impactes possibles, p. ex. 2064-2064"
    )
    diameter_km: float | None = Field(
        ..., ge=0, description="Diàmetre estimat en km; null si no se sap"
    )

    @classmethod
    def of(cls, risk: ImpactRisk | None) -> Self | None:
        if risk is None:
            return None
        return cls.model_validate(risk.model_dump(exclude={"designation"}))


class CloseApproachResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    designation: str = Field(..., description="Designació de JPL, p. ex. 2026 WZ4")
    approach_at: AwareDatetime = Field(
        ..., description="Instant de màxima aproximació (UTC)"
    )
    distance_km: float = Field(..., ge=0, description="Distància nominal en km")
    distance_min_km: float = Field(..., ge=0, description="Distància mínima (3σ)")
    distance_max_km: float = Field(..., ge=0, description="Distància màxima (3σ)")
    distance_lunar: float = Field(
        ..., ge=0, description="Distància en distàncies lunars (384.400 km)"
    )
    velocity_km_s: float = Field(..., ge=0, description="Velocitat relativa en km/s")
    absolute_magnitude: float | None = Field(
        ..., description="Magnitud absoluta H; null si JPL no la dona"
    )

    @classmethod
    def of(cls, approach: CloseApproach) -> Self:
        return cls(
            designation=approach.designation,
            approach_at=approach.approach_at,
            distance_km=approach.distance_km,
            distance_min_km=approach.distance_min_km,
            distance_max_km=approach.distance_max_km,
            distance_lunar=approach.distance_lunar,
            velocity_km_s=approach.velocity_km_s,
            absolute_magnitude=approach.absolute_magnitude,
        )


class AsteroidApproachResponse(CloseApproachResponse):
    impact_risk: ImpactRiskResponse | None = Field(
        ..., description="Risc d'impacte de Sentry; null si l'objecte no hi és"
    )

    @classmethod
    def of_approach(cls, item: AsteroidApproach) -> Self:
        return cls(
            **CloseApproachResponse.of(item.approach).model_dump(),
            impact_risk=ImpactRiskResponse.of(item.risk),
        )


class AsteroidDetailResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    designation: str = Field(..., description="Designació de JPL")
    absolute_magnitude: float | None = Field(
        ..., description="Magnitud absoluta H; null sense aproximacions"
    )
    impact_risk: ImpactRiskResponse | None = Field(
        ..., description="Risc d'impacte de Sentry; null si l'objecte no hi és"
    )
    approaches: list[CloseApproachResponse] = Field(
        ..., description="Aproximacions dels propers 10 anys a 0,2 ua o menys"
    )

    @classmethod
    def of(cls, detail: AsteroidDetail) -> Self:
        return cls(
            designation=detail.designation,
            absolute_magnitude=detail.absolute_magnitude,
            impact_risk=ImpactRiskResponse.of(detail.risk),
            approaches=[CloseApproachResponse.of(a) for a in detail.approaches],
        )


# Real values of 99942 Apophis (JPL, 02/12/2026), with every field filled.
_APOPHIS: dict[str, Any] = {
    "designation": "99942",
    "approach_at": "2029-04-13T21:46:00Z",
    "distance_km": 38011.6,
    "distance_min_km": 38008.3,
    "distance_max_km": 38014.9,
    "distance_lunar": 0.0989,
    "velocity_km_s": 7.4225,
    "absolute_magnitude": 19.09,
}
_RISK: dict[str, Any] = {
    "impact_probability": 2.952e-06,
    "palermo_cumulative": -6.15,
    "palermo_max": -6.15,
    "torino_max": 0,
    "potential_impacts": 1,
    "years": "2064-2064",
    "diameter_km": 0.018,
}
LIST_EXAMPLE = [{**_APOPHIS, "impact_risk": _RISK}]
DETAIL_EXAMPLE = {
    "designation": "99942",
    "absolute_magnitude": 19.09,
    "impact_risk": _RISK,
    "approaches": [_APOPHIS],
}
