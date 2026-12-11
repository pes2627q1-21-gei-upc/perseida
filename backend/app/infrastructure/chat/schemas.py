"""Public DTOs of the chat REST API (TG-455, rooms of outings TG-668)."""

import uuid
from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, Field, model_validator

from app.domain.shared.moderation import ModerationStatus


class ChatAuthorResponse(BaseModel):
    id: uuid.UUID = Field(description="Identificador de l'autora.")
    name: str | None = Field(
        description=(
            "Nom del perfil de l'autora; `null` si no en té. Mai és el correu: "
            "l'app hi posa un nom genèric."
        ),
    )


class ChatMessageResponse(BaseModel):
    id: uuid.UUID = Field(description="Identificador del missatge (UUIDv7).")
    room_id: uuid.UUID = Field(description="Sala a la qual pertany.")
    author: ChatAuthorResponse
    text: str = Field(description="Text del missatge, ja netejat pel servidor.")
    sent_at: AwareDatetime = Field(
        description="Instant d'enviament (el posa el servidor)."
    )
    moderation_status: ModerationStatus = Field(
        description=(
            "Estat de moderació (TG-81): l'autora veu `pending` o `in_review` als "
            "seus; la resta només rep missatges `approved`."
        )
    )

    hidden: bool = Field(
        default=False,
        description=(
            "Ocultat per moderació (TG-740): es manté al fil, però `text` és buit; "
            "l'app hi escriu «Missatge ocultat per moderació»."
        ),
    )

    @model_validator(mode="after")
    def _hide_the_text(self) -> Self:
        # The text of a hidden message never leaves the server.
        if self.hidden:
            self.text = ""
        return self


class ChatRoomResponse(BaseModel):
    id: uuid.UUID = Field(description="Identificador de la sala.")
    kind: Literal["event", "outing"] = Field(
        description="De què penja la sala: un esdeveniment o una sortida."
    )
    event_id: uuid.UUID | None = Field(
        description="Esdeveniment de la sala; `null` si és d'una sortida."
    )
    outing_id: uuid.UUID | None = Field(
        description="Sortida de la sala; `null` si és d'un esdeveniment."
    )
    created_at: AwareDatetime = Field(description="Instant de creació de la sala.")
    last_message: ChatMessageResponse | None = Field(
        default=None,
        description="Últim missatge de la sala; null si encara no n'hi ha.",
    )


class ChatHistoryResponse(BaseModel):
    messages: list[ChatMessageResponse] = Field(
        description="Pàgina d'historial, del missatge més nou al més antic."
    )
    next_cursor: str | None = Field(
        default=None,
        description="Cursor opac per a `before`; null si no hi ha més antics.",
    )
