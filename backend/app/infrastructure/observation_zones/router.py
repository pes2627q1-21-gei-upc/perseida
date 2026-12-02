from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.observation_zones.errors import OBSERVATION_TIME_OUT_OF_RANGE
from app.domain.observation_zones.models import ZoneProximity
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.observation_zones.dependencies import (
    ZoneRecommendationServiceDep,
)
from app.infrastructure.observation_zones.schemas import RecommendedZoneResponse
from app.infrastructure.users.dependencies import UserServiceDep

router = APIRouter(prefix="/observation-zones", tags=["observation-zones"])

# Observation zones near the user, best to observe first (TG-71). Needs a session.
MAX_RADIUS_KM = 500
DEFAULT_RADIUS_KM = 100


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_RESPONSES: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    422: _problem(
        "Paràmetre absent o fora de rang (`VALIDATION_ERROR`), o `at` anterior a "
        f"l'hora actual o posterior a 15 dies (`{OBSERVATION_TIME_OUT_OF_RANGE}`)."
    ),
    503: _problem(
        f"Open-Meteo no respon i no hi ha previsió desada (`{WEATHER_UNAVAILABLE}`), "
        f"o no es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."
    ),
}


@router.get(
    "/recommended",
    operation_id="list_recommended_observation_zones",
    response_model=list[RecommendedZoneResponse],
    summary="Zones d'observació recomanades",
    description=(
        "Zones d'observació dins del radi, amb la nuvolositat a l'hora `at` (ara, "
        "si no s'indica), la contaminació lumínica i una puntuació de 0 a 100: "
        "`round(0,50 · (100 − núvols) + 0,35 · (9 − Bortle) / 8 · 100 + "
        "0,15 · (1 − distància / radi) · 100)`, arrodonida cap amunt a partir de "
        "0,5. Ordenades per puntuació descendent; empat per distància i per `id`."
    ),
    response_description="Les zones recomanades; buit si no n'hi ha cap al radi.",
    responses=_RESPONSES,
)
async def list_recommended_observation_zones(
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: ZoneRecommendationServiceDep,
    lat: Annotated[
        float, Query(ge=-90, le=90, description="Latitud de la usuària (WGS 84).")
    ],
    lon: Annotated[
        float, Query(ge=-180, le=180, description="Longitud de la usuària (WGS 84).")
    ],
    radius_km: Annotated[
        float,
        Query(gt=0, le=MAX_RADIUS_KM, description="Radi de cerca en km."),
    ] = DEFAULT_RADIUS_KM,
    at: Annotated[
        datetime | None,
        Query(
            description=(
                "Hora de l'observació (ISO 8601 amb zona), d'ara a ara + 15 dies; "
                "per defecte, ara."
            )
        ),
    ] = None,
) -> list[RecommendedZoneResponse]:
    await users.get_profile(session.sub)
    near = ZoneProximity.create(latitude=lat, longitude=lon, radius_km=radius_km)
    zones = await service.recommend(near, at)
    return [RecommendedZoneResponse.of(zone) for zone in zones]
