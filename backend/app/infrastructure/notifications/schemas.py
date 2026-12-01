"""Request and response bodies of ``/api/users/me/notification-preferences``
(TG-74).

The request validates each field here, so a 422 names the field in ``errors[]``;
the domain keeps the same rules as a safety net.
"""

from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator
from pydantic_core import PydanticCustomError

from app.domain.notifications.models import (
    RADIUS_MAX_KM,
    RADIUS_MIN_KM,
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)

_CATEGORIES = (
    "Categories d'esdeveniment de les quals es vol rebre avisos, sense repetits; "
    "buida vol dir notificacions apagades"
)
_LEAD_TIMES = (
    "Antelacions dels avisos (`1h`, `1d`, `7d`), sense repetits; obligatòria si hi "
    "ha categories"
)
_LOCATION = "Punt i radi on es volen els esdeveniments; null vol dir a qualsevol lloc"


class NotificationLocationBody(BaseModel):
    """A point and a radius: the three values go together."""

    model_config = ConfigDict(extra="forbid")

    latitude: float = Field(..., strict=True, ge=-90, le=90, examples=[41.3874])
    longitude: float = Field(..., strict=True, ge=-180, le=180, examples=[2.1686])
    radius_km: int = Field(
        ...,
        strict=True,
        ge=RADIUS_MIN_KM,
        le=RADIUS_MAX_KM,
        description=f"Radi en quilòmetres, d'{RADIUS_MIN_KM} a {RADIUS_MAX_KM}",
        examples=[50],
    )


class NotificationPreferenceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    categories: list[NotificationCategory] = Field(..., description=_CATEGORIES)
    lead_times: list[LeadTime] = Field(..., description=_LEAD_TIMES)
    location: NotificationLocationBody | None = Field(None, description=_LOCATION)

    @field_validator("categories")
    @classmethod
    def _categories_not_repeated(
        cls, value: list[NotificationCategory]
    ) -> list[NotificationCategory]:
        if len(set(value)) != len(value):
            raise PydanticCustomError(
                "duplicated", "Les categories no es poden repetir"
            )
        return value

    @field_validator("lead_times")
    @classmethod
    def _lead_times_valid(
        cls, value: list[LeadTime], info: ValidationInfo
    ) -> list[LeadTime]:
        if len(set(value)) != len(value):
            raise PydanticCustomError(
                "duplicated", "Les antelacions no es poden repetir"
            )
        if not value and info.data.get("categories"):
            raise PydanticCustomError(
                "required", "Cal almenys una antelació si hi ha categories"
            )
        return value


class NotificationPreferenceResponse(BaseModel):
    categories: list[NotificationCategory] = Field(..., description=_CATEGORIES)
    lead_times: list[LeadTime] = Field(..., description=_LEAD_TIMES)
    location: NotificationLocationBody | None = Field(..., description=_LOCATION)

    @classmethod
    def of(cls, preference: NotificationPreference) -> Self:
        location: dict[str, Any] | None = None
        if preference.location is not None:
            location = {
                "latitude": preference.location.latitude,
                "longitude": preference.location.longitude,
                "radius_km": preference.radius_km,
            }
        return cls.model_validate(
            {
                "categories": list(preference.categories),
                "lead_times": list(preference.lead_times),
                "location": location,
            }
        )
