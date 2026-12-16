"""Request and response bodies of the push devices API (TG-73)."""

import uuid
from typing import Self

from pydantic import BaseModel, ConfigDict, Field

from app.domain.devices.errors import TOKEN_MAX_LENGTH
from app.domain.devices.models import DeviceRegistration, Platform

TITLE_MAX_LENGTH = 100
BODY_MAX_LENGTH = 500


class RegisterDeviceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(
        ...,
        min_length=1,
        max_length=TOKEN_MAX_LENGTH,
        description="Token FCM del dispositiu",
    )
    platform: Platform = Field(..., description="Sistema del dispositiu")


class DeviceResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador del registre")
    platform: Platform = Field(..., description="Sistema del dispositiu")

    @classmethod
    def build(cls, device: DeviceRegistration) -> Self:
        return cls(id=device.id, platform=device.platform)


class UnregisterDeviceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(
        ...,
        min_length=1,
        max_length=TOKEN_MAX_LENGTH,
        description="Token FCM del dispositiu a donar de baixa",
    )


class PushTestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: uuid.UUID = Field(..., description="Usuari destinatari de la prova")
    title: str = Field(
        ..., min_length=1, max_length=TITLE_MAX_LENGTH, description="Títol del push"
    )
    body: str = Field(
        ..., min_length=1, max_length=BODY_MAX_LENGTH, description="Cos del push"
    )


class PushTestResponse(BaseModel):
    sent: int = Field(..., ge=0, description="Dispositius als quals s'ha enviat")
