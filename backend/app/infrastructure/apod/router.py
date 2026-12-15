import datetime as dt
from typing import Annotated, Self

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, Field

from app.application.apod.errors import APOD_UNAVAILABLE
from app.domain.apod.models import Apod, MediaType
from app.domain.shared.language import Language
from app.infrastructure.api.params import IsoDate
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.apod.dependencies import (
    ApodActivityServiceDep,
    ApodServiceDep,
)
from app.infrastructure.auth.dependencies import OptionalSessionDep

router = APIRouter(tags=["apod"])


class ApodResponse(BaseModel):
    date: dt.date = Field(..., description="Data de l'APOD", examples=["2026-10-14"])
    title: str = Field(..., description="Títol de la imatge o vídeo")
    explanation: str = Field(..., description="Explicació de la NASA")
    media_type: MediaType = Field(..., description="Tipus de contingut (image, video)")
    url: str = Field(..., description="URL del contingut multimèdia")
    copyright: str | None = Field(
        default=None, description="Autoria, si l'APOD no és de domini públic"
    )

    @classmethod
    def from_apod(cls, apod: Apod) -> Self:
        return cls(
            date=apod.apod_date,
            title=apod.title,
            explanation=apod.explanation,
            media_type=apod.media_type,
            url=apod.media_url,
            copyright=apod.copyright,
        )


@router.get(
    "/apod",
    operation_id="get_apod",
    response_model=ApodResponse,
    status_code=status.HTTP_200_OK,
    summary="Imatge astronòmica del dia (APOD)",
    description=(
        "Retorna l'APOD de la data indicada o, si no se'n dona cap, el d'avui "
        "(data UTC). La data ha d'estar entre el 16/06/1995 i avui. "
        "L'endpoint és públic: la sessió (capçalera `Authorization: Bearer`) és "
        "opcional i, si n'hi ha una de vàlida, registra l'activitat del dia de la "
        "ratxa. Una sessió absent o invàlida no és un error i no canvia la resposta. "
        "Amb `lang`, el títol i l'explicació arriben traduïts a aquest idioma i la "
        "traducció es desa a la cache; si no es pot traduir, arriben en l'anglès de "
        "la NASA."
    ),
    response_description="L'APOD de la data demanada.",
    responses={
        422: {
            "model": ProblemDetails,
            "description": "Data amb format incorrecte, futura o anterior al "
            "16/06/1995, o `lang` no suportat.",
            "content": PROBLEM_CONTENT,
        },
        500: {
            "model": ProblemDetails,
            "description": "Error inesperat.",
            "content": PROBLEM_CONTENT,
        },
        503: {
            "model": ProblemDetails,
            "description": "La NASA no respon i no hi ha dada a la cache "
            f"(code `{APOD_UNAVAILABLE}`).",
            "content": PROBLEM_CONTENT,
        },
    },
)
async def get_apod(
    service: ApodServiceDep,
    session: OptionalSessionDep,
    activity: ApodActivityServiceDep,
    day: Annotated[
        IsoDate | None,
        Query(
            alias="date",
            description="Data de l'APOD (YYYY-MM-DD). Per defecte, avui.",
            examples=["2026-10-14"],
        ),
    ] = None,
    lang: Annotated[
        Language | None,
        Query(
            description="Idioma del títol i l'explicació (ca, es o en). Per "
            "defecte, l'anglès original de la NASA.",
        ),
    ] = None,
) -> ApodResponse:
    """Retorna l'APOD d'avui o d'una data concreta, en l'idioma demanat."""
    apod = await service.get_apod(day, lang)
    if session is not None:
        await activity.register_visit(session.sub)
    return ApodResponse.from_apod(apod)
