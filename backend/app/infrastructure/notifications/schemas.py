"""Request and response bodies of ``/api/users/me/notification-preferences``
(TG-74).

The request validates each field here, so a 422 names the field in ``errors[]``;
the domain keeps the same rules as a safety net.
"""

from typing import Self

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator
from pydantic_core import PydanticCustomError

from app.domain.notifications.models import (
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
_LOCATION = (
    "Obsolet (TG-875): les apps antigues encara l'envien; s'accepta i no es desa, "
    "i la resposta sempre és null"
)
_SWITCH = "Avisos {}; si no s'envia, es conserva el valor desat"
# What the old apps may send; nothing is filtered by place any more.
RADIUS_MIN_KM = 1
RADIUS_MAX_KM = 20000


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
    location: NotificationLocationBody | None = Field(
        None, description=_LOCATION, deprecated=True
    )
    new_followers: bool | None = Field(
        None, strict=True, description=_SWITCH.format("de nous seguidors")
    )
    photo_votes: bool | None = Field(
        None, strict=True, description=_SWITCH.format("de vots a les fotos")
    )
    daily_image: bool | None = Field(
        None, strict=True, description=_SWITCH.format("de la imatge del dia")
    )
    direct_messages: bool | None = Field(
        None, strict=True, description=_SWITCH.format("de missatges privats")
    )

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
    location: NotificationLocationBody | None = Field(
        ..., description=_LOCATION, deprecated=True
    )
    new_followers: bool
    photo_votes: bool
    daily_image: bool
    direct_messages: bool

    @classmethod
    def of(cls, preference: NotificationPreference) -> Self:
        return cls(
            categories=list(preference.categories),
            lead_times=list(preference.lead_times),
            location=None,
            new_followers=preference.new_followers,
            photo_votes=preference.photo_votes,
            daily_image=preference.daily_image,
            direct_messages=preference.direct_messages,
        )
