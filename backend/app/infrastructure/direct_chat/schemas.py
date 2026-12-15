"""Public direct-chat REST schemas."""

import uuid
from typing import Self

from pydantic import (
    AliasChoices,
    AwareDatetime,
    BaseModel,
    Field,
    field_validator,
    model_validator,
)

from app.domain.direct_chat.models import DirectMessageKind
from app.domain.shared.images import media_url
from app.domain.shared.moderation import ModerationStatus


class OpenDirectConversationRequest(BaseModel):
    user_id: uuid.UUID


class DirectConversationResponse(BaseModel):
    id: uuid.UUID
    user_a_id: uuid.UUID
    user_b_id: uuid.UUID
    created_at: AwareDatetime


class DirectMessageResponse(BaseModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    sender_id: uuid.UUID
    text: str
    image_url: str | None = Field(
        default=None,
        validation_alias=AliasChoices("image_url", "image_path"),
        description=(
            "Foto del missatge (TG-949): ruta `/media/chat/<uuid>.jpg` o `.png`, "
            "servida per nginx-proxy-manager; `null` si és només text. Si hi ha foto, "
            "`text` pot ser buit."
        ),
    )
    sent_at: AwareDatetime
    moderation_status: ModerationStatus = Field(
        description=(
            "Estat de moderació (TG-81): l'autora veu `pending` o `in_review` als "
            "seus; l'altra participant només rep missatges `approved`."
        )
    )

    hidden: bool = Field(
        default=False,
        description=(
            "Ocultat per moderació (TG-740): es manté al fil, però `text` és buit; "
            "l'app hi escriu «Missatge ocultat per moderació»."
        ),
    )

    kind: DirectMessageKind = Field(
        default=DirectMessageKind.TEXT,
        description=(
            "`text` (escrit per un usuari) o un missatge del minijoc (TG-97): "
            "`minigame_challenge` o `minigame_result`, que l'app mostra com una "
            "targeta."
        ),
    )
    minigame_challenge_id: uuid.UUID | None = Field(
        default=None,
        description="El repte d'un missatge del minijoc; null per a un text.",
    )

    @field_validator("image_url")
    @classmethod
    def _as_url(cls, value: str | None) -> str | None:
        # The domain holds the relative path; an address is already one.
        if value is None or value.startswith("/media/"):
            return value
        return media_url(value)

    @model_validator(mode="after")
    def _hide_the_text(self) -> Self:
        # The text and the photo of a hidden message never leave the server.
        if self.hidden:
            self.text = ""
            self.image_url = None
        return self


class DirectHistoryResponse(BaseModel):
    messages: list[DirectMessageResponse]
    next_cursor: str | None


class MarkDirectReadRequest(BaseModel):
    last_message_id: uuid.UUID
