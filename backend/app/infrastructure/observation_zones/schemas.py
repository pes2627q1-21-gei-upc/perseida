"""Response body of ``GET /api/observation-zones/recommended`` (TG-71)."""

import uuid
from typing import Self

from pydantic import BaseModel, ConfigDict, Field

from app.domain.observation_zones.models import LightPollution, RecommendedZone


class RecommendedZoneResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: uuid.UUID = Field(..., description="Identificador (UUIDv7) de la zona")
    name: str = Field(..., description="Nom de la zona")
    latitude: float = Field(..., description="Latitud de la zona (WGS 84)")
    longitude: float = Field(..., description="Longitud de la zona (WGS 84)")
    distance_km: float = Field(
        ..., ge=0, description="Distància en km des de la ubicació de la petició"
    )
    cloud_coverage: int = Field(
        ..., ge=0, le=100, description="Percentatge de cel cobert a l'hora `at`"
    )
    light_pollution: LightPollution = Field(
        ..., description="Contaminació lumínica segons la classe de Bortle"
    )
    recommendation_score: int = Field(
        ...,
        ge=0,
        le=100,
        description="Puntuació de 0 a 100; com més alta, millor per observar",
    )

    @classmethod
    def of(cls, item: RecommendedZone) -> Self:
        zone = item.zone
        return cls(
            id=zone.id,
            name=zone.name,
            latitude=zone.location.latitude,
            longitude=zone.location.longitude,
            distance_km=item.distance_km,
            cloud_coverage=item.cloud_coverage,
            light_pollution=zone.light_pollution,
            recommendation_score=item.recommendation_score,
        )
