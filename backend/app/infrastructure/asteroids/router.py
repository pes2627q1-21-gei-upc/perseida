from typing import Annotated, Any

from fastapi import APIRouter, Path, Query

from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.asteroids.dependencies import AsteroidServiceDep
from app.infrastructure.asteroids.schemas import (
    DETAIL_EXAMPLE,
    LIST_EXAMPLE,
    AsteroidApproachResponse,
    AsteroidDetailResponse,
)

router = APIRouter(prefix="/asteroids", tags=["asteroids"])

# Near-Earth asteroids from JPL (TG-54). Public, as the events.
DEFAULT_DAYS = 30
MAX_DAYS = 60
DEFAULT_MAX_DISTANCE_AU = 0.05
MAX_DISTANCE_AU = 0.2
# Longer than any JPL designation; nothing longer is sent to JPL.
MAX_DESIGNATION_LENGTH = 64


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_RESPONSES: dict[int | str, dict[str, Any]] = {
    422: _problem("Paràmetre fora de rang (`VALIDATION_ERROR`)."),
    # Sent by the proxy, not the API (zone `asteroids_per_ip`, infra/nginx-proxy-manager).
    429: _problem(
        "Massa peticions (`RATE_LIMITED`); `Retry-After` diu quants segons esperar."
    ),
    500: _problem("Error inesperat (`INTERNAL_ERROR`)."),
    503: _problem(
        f"JPL no respon i no hi ha cap resposta desada (`{ASTEROID_DATA_UNAVAILABLE}`)."
    ),
}


@router.get(
    "/close-approaches",
    operation_id="list_close_approaches",
    response_model=list[AsteroidApproachResponse],
    summary="Asteroides que passen a prop de la Terra",
    description=(
        "Aproximacions dels propers `days` dies a `max_dist_au` unitats "
        "astronòmiques o menys (JPL CNEOS CAD), per data i després per distància, "
        "cadascuna amb el risc d'impacte de Sentry (`null` si l'objecte no hi és). "
        "Es desen 6 h (Sentry, 24 h)."
    ),
    response_description="Les aproximacions; buit si no n'hi ha cap.",
    responses={
        **_RESPONSES,
        200: {"content": {"application/json": {"example": LIST_EXAMPLE}}},
    },
)
async def list_close_approaches(
    service: AsteroidServiceDep,
    days: Annotated[
        int, Query(ge=1, le=MAX_DAYS, description="Dies a partir d'ara.")
    ] = DEFAULT_DAYS,
    max_dist_au: Annotated[
        float,
        Query(
            gt=0,
            le=MAX_DISTANCE_AU,
            description="Distància màxima en unitats astronòmiques.",
        ),
    ] = DEFAULT_MAX_DISTANCE_AU,
) -> list[AsteroidApproachResponse]:
    approaches = await service.close_approaches(days, max_dist_au)
    return [AsteroidApproachResponse.of_approach(item) for item in approaches]


@router.get(
    "/{designation}",
    operation_id="get_asteroid",
    response_model=AsteroidDetailResponse,
    summary="Detall d'un asteroide",
    description=(
        "Risc d'impacte (Sentry) i aproximacions dels propers 10 anys a 0,2 ua o "
        "menys (CAD) d'un objecte. La designació va codificada a la URL "
        "(`2026%20WZ4`)."
    ),
    responses={
        **_RESPONSES,
        200: {"content": {"application/json": {"example": DETAIL_EXAMPLE}}},
        404: _problem(f"JPL no coneix la designació (`{ASTEROID_NOT_FOUND}`)."),
    },
)
async def get_asteroid(
    service: AsteroidServiceDep,
    designation: Annotated[
        str,
        Path(
            min_length=1,
            max_length=MAX_DESIGNATION_LENGTH,
            description="Designació de JPL, p. ex. 99942 o 2026 WZ4.",
        ),
    ],
) -> AsteroidDetailResponse:
    return AsteroidDetailResponse.of(await service.detail(designation))
