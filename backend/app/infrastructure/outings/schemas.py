"""Request and response bodies of ``/api/outings`` (TG-629)."""

import uuid
from typing import Annotated, Any, Self

from pydantic import (
    UUID7,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    WithJsonSchema,
    model_validator,
)

from app.domain.outings.models import (
    DESCRIPTION_MAX_LENGTH,
    PLACE_ADDRESS_MAX_LENGTH,
    PLACE_NAME_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    OutingDetails,
)
from app.infrastructure.api.schemas import ProblemDetails
from app.infrastructure.events.schemas import EventLocation, UtcDatetime

# Validated as UUIDv7, published as the standard ``uuid`` format (as EventId).
Uuid7 = Annotated[UUID7, WithJsonSchema({"type": "string", "format": "uuid"})]
# An event id that is sent: any UUID; one that is not stored answers
# OUTING_EVENT_NOT_FOUND, so the schema and the validator say the same.
SentEventId = uuid.UUID
# No max_length here: the domain measures the text after cleaning it and answers
# OUTING_TITLE_TOO_LONG or OUTING_DESCRIPTION_TOO_LONG (decision of Raquel, 17/11/2026).
Title = str
Description = str

_TITLE = f"Títol, d'1 a {TITLE_MAX_LENGTH} caràcters"
_DESCRIPTION = f"Descripció, de 0 a {DESCRIPTION_MAX_LENGTH} caràcters"
_STARTS_AT = "Inici (ISO 8601 amb zona horària); no pot ser en el passat"
_ENDS_AT = "Fi (ISO 8601 amb zona horària); no pot ser anterior a l'inici"
_EVENT_ID = "Esdeveniment astronòmic relacionat; null si no n'hi ha"
CLIENT_UPDATED_AT = (
    "Quan la usuària ha fet el canvi (ISO 8601 amb zona horària), per a les "
    "escriptures fetes sense connexió (last-write-wins). Si és més antic que "
    "l'última escriptura desada, no s'aplica (409 `STALE_WRITE`); si és en el "
    "futur, compta l'hora del servidor. Sense aquest camp, el canvi és d'ara."
)
_CLIENT_ID = (
    "Clau d'idempotència que genera el client. Si l'autora ja ha creat una sortida "
    "amb aquesta clau, es retorna aquella (201) i no se'n crea cap altra."
)
_PLACE = (
    "Local recomanat triat com a lloc de trobada (nom i adreça); null si el lloc "
    "s'ha triat d'una altra manera. Si es canvia `location` sense `place`, "
    "s'esborra."
)


class OutingPlaceBody(BaseModel):
    """Name and address of a recommended local (TG-661). Like the title, the
    length is measured by the domain after cleaning (OUTING_PLACE_INVALID)."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(
        ...,
        description=f"Nom del local, d'1 a {PLACE_NAME_MAX_LENGTH} caràcters",
        examples=["Biblioteca Sant Pau - Santa Creu"],
    )
    address: str = Field(
        "",
        description=f"Adreça, de 0 a {PLACE_ADDRESS_MAX_LENGTH} caràcters",
        examples=["Carrer del Carme, 47"],
    )


class OutingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title = Field(..., description=_TITLE, examples=["Perseides al Montsec"])
    description: Description = Field("", description=_DESCRIPTION)
    starts_at: AwareDatetime = Field(..., description=_STARTS_AT)
    ends_at: AwareDatetime = Field(..., description=_ENDS_AT)
    location: EventLocation = Field(..., description="Lloc de trobada")
    place: OutingPlaceBody | None = Field(None, description=_PLACE)
    event_id: SentEventId | None = Field(None, description=_EVENT_ID)
    client_id: uuid.UUID | None = Field(None, description=_CLIENT_ID)


# Fields of a PATCH that may be left out but never be null (only ``event_id`` may).
_NOT_NULL = ("title", "description", "starts_at", "ends_at", "location")


def _publish_not_null(schema: dict[str, Any]) -> None:
    """Drop the ``null`` branch that ``T | None`` adds to the fields of ``_NOT_NULL``:
    the published schema must say what the validator accepts."""
    for name in _NOT_NULL:
        field = schema["properties"][name]
        branches = [b for b in field.pop("anyOf") if b.get("type") != "null"]
        field.update(branches[0])
        field.pop("default", None)


class OutingUpdate(BaseModel):
    """Only the fields sent change. ``event_id: null`` unlinks the event and
    ``place: null`` clears the place; the other fields may be left out but never be
    null."""

    model_config = ConfigDict(extra="forbid", json_schema_extra=_publish_not_null)

    title: Title | None = Field(None, description=_TITLE)
    description: Description | None = Field(None, description=_DESCRIPTION)
    starts_at: AwareDatetime | None = Field(None, description=_STARTS_AT)
    ends_at: AwareDatetime | None = Field(None, description=_ENDS_AT)
    location: EventLocation | None = Field(None, description="Lloc de trobada")
    place: OutingPlaceBody | None = Field(None, description=_PLACE)
    event_id: SentEventId | None = Field(None, description=_EVENT_ID)
    client_updated_at: AwareDatetime | None = Field(None, description=CLIENT_UPDATED_AT)

    @model_validator(mode="after")
    def _only_event_id_may_be_null(self) -> Self:
        for name in self.model_fields_set.intersection(_NOT_NULL):
            if getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class OutingAuthorResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Uuid7 = Field(..., description="Identificador de l'autora")
    display_name: str | None = Field(..., description="Nom del perfil de Google")
    avatar_url: str | None = Field(..., description="Avatar del perfil de Google")


class OutingResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: Uuid7 = Field(..., description="Identificador de la sortida (UUIDv7)")
    title: str = Field(..., description=_TITLE)
    description: str = Field(..., description=_DESCRIPTION)
    starts_at: UtcDatetime = Field(..., description="Inici (ISO 8601, UTC)")
    ends_at: UtcDatetime = Field(..., description="Fi (ISO 8601, UTC)")
    location: EventLocation = Field(..., description="Lloc de trobada")
    place: OutingPlaceBody | None = Field(..., description=_PLACE)
    event_id: Uuid7 | None = Field(..., description=_EVENT_ID)
    author: OutingAuthorResponse = Field(..., description="Qui ha creat la sortida")
    created_at: UtcDatetime = Field(..., description="Creació (ISO 8601, UTC)")
    updated_at: UtcDatetime = Field(..., description="Última edició (ISO 8601, UTC)")
    is_participant: bool = Field(
        ...,
        description=(
            "Si la usuària de la sessió participa en la sortida; l'autora sempre hi "
            "participa"
        ),
    )

    @classmethod
    def of(cls, details: OutingDetails, *, is_participant: bool) -> OutingResponse:
        outing = details.outing
        fields: dict[str, Any] = outing.model_dump(exclude={"author_id", "client_id"})
        fields["author"] = details.author.model_dump()
        fields["is_participant"] = is_participant
        return cls.model_validate(fields)


class OutingStaleWriteProblem(ProblemDetails):
    """The 409 ``STALE_WRITE`` of an outing, with the outing as it is now."""

    current: OutingResponse = Field(..., description="La sortida tal com és ara")


class OutingPageResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outings: list[OutingResponse] = Field(..., description="Les sortides de la pàgina")
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; null a l'última"
    )
