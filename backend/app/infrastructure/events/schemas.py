"""Public event DTO: the contract shared with #351, #52 and Spotwise (task #387).

Any change here changes the contract: it must be notified to Spotwise
(vault: arquitectura/contracte-esdeveniments).
"""

from datetime import UTC, date, timedelta
from typing import Annotated, Any, Literal, Self

from pydantic import (
    UUID7,
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    TypeAdapter,
    WithJsonSchema,
    field_validator,
    model_validator,
)

from app.domain.events.models import EventCategory
from app.domain.events.technical_data import EventDetails
from app.domain.shared.text import safe_https_url


def _require_https(value: str | None) -> str | None:
    if value is None:
        return None
    url = safe_https_url(value)
    if url is None:
        raise ValueError("source_url must be a plain https URL")
    return url


UtcDatetime = Annotated[AwareDatetime, AfterValidator(lambda v: v.astimezone(UTC))]
# UUIDv7 is validated, but published as the standard ``uuid`` format so that
# generated clients (openapi-typescript, schemathesis) understand it.
EventId = Annotated[UUID7, WithJsonSchema({"type": "string", "format": "uuid"})]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class EventLocation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    latitude: float = Field(..., ge=-90, le=90, examples=[28.5618])
    longitude: float = Field(..., ge=-180, le=180, examples=[-80.577])


class EventResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: EventId = Field(
        ..., description="Identificador estable de l'esdeveniment (UUIDv7)"
    )
    title: Text = Field(..., description="Títol, en l'idioma de la font")
    summary: Text = Field(..., description="Descripció breu, en l'idioma de la font")
    category: EventCategory = Field(..., description="Tipus d'esdeveniment")
    starts_at: UtcDatetime = Field(..., description="Inici (ISO 8601, UTC)")
    ends_at: UtcDatetime = Field(
        ..., description="Fi (ISO 8601, UTC); igual a l'inici si és instantani"
    )
    location: EventLocation | None = Field(
        ..., description="Ubicació concreta; null si és visible des de qualsevol lloc"
    )
    source_url: Annotated[str | None, AfterValidator(_require_https)] = Field(
        ..., description="Enllaç a la font (només https); null si no n'hi ha"
    )

    @model_validator(mode="after")
    def _end_not_before_start(self) -> Self:
        if self.ends_at < self.starts_at:
            raise ValueError("ends_at must not be before starts_at")
        return self


# Example response published in the OpenAPI description: the same data as the
# contract fixtures tests/fixtures/events/launch.json and lunar.json (a test
# keeps them equal).
EVENT_EXAMPLES: list[dict[str, Any]] = [
    {
        "id": "01a19288-a3f6-7576-a37b-8926ca81b8fe",
        "title": "Falcon 9 Block 5 | Starlink Group 10-12",
        "summary": (
            "A batch of Starlink satellites launched from Cape Canaveral SLC-40."
        ),
        "category": "launch",
        "starts_at": "2026-11-03T21:15:00Z",
        "ends_at": "2026-11-03T23:45:00Z",
        "location": {"latitude": 28.5618, "longitude": -80.577},
        "source_url": (
            "https://ll.thespacedevs.com/2.3.0/launches/"
            "00000000-0000-4000-8000-000000000000/"
        ),
    },
    {
        "id": "01a19288-a3f6-7576-a37b-89276502d574",
        "title": "Full Moon",
        "summary": "The Moon is fully illuminated as seen from Earth.",
        "category": "lunar",
        "starts_at": "2026-11-24T14:53:00Z",
        "ends_at": "2026-11-24T14:53:00Z",
        "location": None,
        "source_url": None,
    },
]


# --- Event sheet (TG-55): its own DTO, ``EventResponse`` stays as it is. -----
#
# One response per category, told apart by ``category`` (a discriminated
# union), so a client narrows the type of ``technical_data`` on it. Every field
# is required and nullable: a figure the source does not give is ``null``,
# never missing.


class ExplanationResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Text = Field(
        ..., description="Títol curt de l'explicació, en l'idioma `lang`"
    )
    body: Text = Field(
        ..., description="Explicació en text pla (sense HTML ni Markdown), en `lang`"
    )


class LaunchTechnicalDataResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rocket_name: str | None = Field(..., description="Nom del coet (configuració)")
    rocket_family: str | None = Field(..., description="Família del coet")
    provider: str | None = Field(..., description="Proveïdor del llançament")
    status: str | None = Field(..., description="Estat del llançament, segons la font")
    mission_type: str | None = Field(..., description="Tipus de missió")
    orbit: str | None = Field(..., description="Òrbita de destí")
    pad_name: str | None = Field(..., description="Plataforma de llançament")


class LunarTechnicalDataResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    illumination_pct: float | None = Field(
        ..., description="Fracció il·luminada del disc, en % (0-100)"
    )
    distance_km: float | None = Field(..., description="Distància Terra-Lluna, en km")
    angular_diameter_arcmin: float | None = Field(
        ..., description="Diàmetre aparent, en minuts d'arc"
    )
    apsis: Literal["perigee", "apogee"] | None = Field(
        ..., description="`perigee` o `apogee` si la Lluna hi és a prop; si no, null"
    )
    waxing: bool | None = Field(
        ...,
        description=(
            "true si la Lluna creix (de nova a plena), false si minva (de plena "
            "a nova); null si no es pot calcular"
        ),
    )
    eclipse_type: str | None = Field(
        ...,
        description=(
            "Tipus d'eclipsi lunar (Total, Partial, Penumbral); null si no n'hi ha"
        ),
    )
    umbral_magnitude: float | None = Field(
        ..., description="Magnitud umbral de l'eclipsi (sense unitat)"
    )
    penumbral_magnitude: float | None = Field(
        ..., description="Magnitud penumbral de l'eclipsi (sense unitat)"
    )


class ActivityPeriodResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: date = Field(..., description="Primer dia d'activitat (ISO 8601, UTC)")
    end: date = Field(..., description="Darrer dia d'activitat, inclòs (ISO 8601)")


class MeteorShowerTechnicalDataResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    zhr: float | None = Field(
        ..., description="Taxa horària zenital: meteors per hora amb cel fosc ideal"
    )
    peak: date | None = Field(..., description="Dia del màxim (ISO 8601, UTC)")
    period: ActivityPeriodResponse | None = Field(
        ..., description="Dies en què la pluja és activa"
    )
    radiant_constellation: str | None = Field(
        ..., description="Constel·lació del radiant (abreviatura IAU)"
    )
    radiant_ra: float | None = Field(
        ..., description="Ascensió recta del radiant, en graus (0-360)"
    )
    radiant_dec: float | None = Field(
        ..., description="Declinació del radiant, en graus (-90 a 90)"
    )
    entry_velocity_km_s: float | None = Field(
        ..., description="Velocitat d'entrada a l'atmosfera, en km/s"
    )
    population_index: float | None = Field(
        ..., description="Índex de població r (sense unitat)"
    )


class SolarEclipseLocalResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    magnitude: float | None = Field(
        ..., description="Magnitud de l'eclipsi al lloc (sense unitat)"
    )
    obscuration: float | None = Field(
        ..., description="Fracció del disc solar ocultada, de 0 a 1"
    )
    duration: float | None = Field(
        ..., description="Durada de l'eclipsi al lloc, en segons"
    )
    max_time: UtcDatetime | None = Field(
        ..., description="Instant del màxim al lloc (ISO 8601, UTC)"
    )

    @field_validator("duration", mode="before")
    @classmethod
    def _seconds(cls, value: object) -> object:
        return value.total_seconds() if isinstance(value, timedelta) else value


class SolarEclipseTechnicalDataResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    eclipse_type: Literal["total", "annular", "partial", "hybrid"] | None = Field(
        ..., description="Tipus d'eclipsi solar, deduït del títol de la font"
    )
    local: SolarEclipseLocalResponse | None = Field(
        ...,
        description=(
            "Circumstàncies al lloc `lat`/`lon`; null si no es demanen o la font "
            "no en dona"
        ),
    )


class _DetailsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_id: EventId = Field(..., description="Identificador de l'esdeveniment")
    explanation: ExplanationResponse = Field(
        ..., description="Explicació física curada, en l'idioma demanat"
    )


class LaunchDetailsResponse(_DetailsResponse):
    category: Literal["launch"] = Field(..., description="Categoria")
    technical_data: LaunchTechnicalDataResponse


class LunarDetailsResponse(_DetailsResponse):
    category: Literal["lunar"] = Field(..., description="Categoria")
    technical_data: LunarTechnicalDataResponse


class MeteorShowerDetailsResponse(_DetailsResponse):
    category: Literal["meteor_shower"] = Field(..., description="Categoria")
    technical_data: MeteorShowerTechnicalDataResponse


class SolarDetailsResponse(_DetailsResponse):
    category: Literal["solar"] = Field(..., description="Categoria")
    technical_data: SolarEclipseTechnicalDataResponse


EventDetailsResponse = Annotated[
    LaunchDetailsResponse
    | LunarDetailsResponse
    | MeteorShowerDetailsResponse
    | SolarDetailsResponse,
    Field(discriminator="category"),
]
_DETAILS: TypeAdapter[Any] = TypeAdapter(EventDetailsResponse)


def to_details_response(details: EventDetails) -> Any:
    """The response of a sheet: the category picks the response and its data."""
    payload = details.model_dump()
    payload["category"] = details.category.value
    return _DETAILS.validate_python(payload)


_EXPLANATION = {
    "title": "How a rocket reaches space",
    "body": "Plain text that explains what happens, in the language asked for.",
}
# One example per category (fictitious data); a test keeps them valid.
DETAILS_EXAMPLES: list[dict[str, Any]] = [
    {
        "event_id": "01a19288-a3f6-7576-a37b-8926ca81b8fe",
        "category": "launch",
        "technical_data": {
            "rocket_name": "Falcon 9 Block 5",
            "rocket_family": "Falcon",
            "provider": "SpaceX",
            "status": "Go for Launch",
            "mission_type": "Communications",
            "orbit": "Low Earth Orbit",
            "pad_name": "Space Launch Complex 40",
        },
        "explanation": _EXPLANATION,
    },
    {
        "event_id": "01a19288-a3f6-7576-a37b-89276502d574",
        "category": "lunar",
        "technical_data": {
            "illumination_pct": 99.9,
            "distance_km": 363300.0,
            "angular_diameter_arcmin": 32.9,
            "apsis": None,
            "waxing": True,
            "eclipse_type": None,
            "umbral_magnitude": None,
            "penumbral_magnitude": None,
        },
        "explanation": {**_EXPLANATION, "title": "The Moon's fully lit face"},
    },
    {
        "event_id": "01a19288-a3f6-7576-a37b-8929dd7f497f",
        "category": "meteor_shower",
        "technical_data": {
            "zhr": 15.0,
            "peak": "2026-11-17",
            "period": {"start": "2026-11-06", "end": "2026-11-30"},
            "radiant_constellation": "Leo",
            "radiant_ra": 153.0,
            "radiant_dec": 22.0,
            "entry_velocity_km_s": 71.0,
            "population_index": 2.5,
        },
        "explanation": {**_EXPLANATION, "title": "Comet dust burning up"},
    },
    {
        "event_id": "01a19288-a3f6-7576-a37b-892803b0d593",
        "category": "solar",
        "technical_data": {
            "eclipse_type": "total",
            "local": {
                "magnitude": 1.03,
                "obscuration": 1.0,
                "duration": 108.5,
                "max_time": "2026-08-12T18:30:11Z",
            },
        },
        "explanation": {**_EXPLANATION, "title": "Day turns into night"},
    },
]
