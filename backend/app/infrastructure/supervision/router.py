"""Supervision of the admin panel (TG-79): usage metrics and published events.

Only admins and moderators (``require_role``); the rest get 403 INSUFFICIENT_ROLE.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INSUFFICIENT_ROLE,
    INVALID_SESSION,
)
from app.domain.supervision.errors import (
    SUPERVISION_INVALID_CURSOR,
    SUPERVISION_INVALID_RANGE,
)
from app.domain.supervision.models import (
    PAGE_DEFAULT_LIMIT,
    PAGE_MAX_LIMIT,
    EventFilter,
    SupervisedCategory,
)
from app.domain.users.models import Role, User
from app.infrastructure.api.params import IsoDate
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.supervision.dependencies import SupervisionServiceDep
from app.infrastructure.supervision.schemas import (
    SupervisedEventPageResponse,
    UsageMetricsResponse,
)
from app.infrastructure.users.dependencies import require_role

router = APIRouter(prefix="/admin", tags=["admin"])

StaffDep = Annotated[User, Depends(require_role(Role.ADMIN, Role.MODERATOR))]


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_STAFF_ERRORS: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El rol no és administrador ni moderador (`{INSUFFICIENT_ROLE}`) o el compte "
        f"és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    503: _problem(
        f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de dades "
        "no respon (`DATABASE_UNAVAILABLE`)."
    ),
}


@router.get(
    "/metrics",
    operation_id="get_usage_metrics",
    response_model=UsageMetricsResponse,
    status_code=status.HTTP_200_OK,
    summary="Mètriques d'ús (administració)",
    description=(
        "Xifres agregades de la plataforma: usuaris, actius, registres nous i "
        "activitat dels últims 7 i 30 dies. Es calculen com a molt cada 5 minuts."
    ),
    response_description="Les mètriques del moment.",
    responses=_STAFF_ERRORS,
)
async def get_usage_metrics(
    _staff: StaffDep, supervision: SupervisionServiceDep
) -> UsageMetricsResponse:
    """Retorna les mètriques d'ús."""
    return UsageMetricsResponse.build(await supervision.usage_metrics())


@router.get(
    "/events",
    operation_id="list_supervised_events",
    response_model=SupervisedEventPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Esdeveniments publicats (administració)",
    description=(
        "Llista els esdeveniments amb les seves subscripcions, publicacions i "
        "sortides, de l'inici més tardà al més primerenc, paginats per cursor: per "
        "a la pàgina següent, envia `next_cursor` com a `cursor`. Es pot filtrar "
        "per categoria i per dies d'inici (UTC, tots dos inclosos)."
    ),
    response_description="Una pàgina d'esdeveniments.",
    responses={
        **_STAFF_ERRORS,
        422: _problem(
            f"Cursor invàlid (`{SUPERVISION_INVALID_CURSOR}`), rang de dates "
            f"invertit (`{SUPERVISION_INVALID_RANGE}`) o paràmetres mal formats "
            "(`VALIDATION_ERROR`)."
        ),
    },
)
async def list_supervised_events(
    _staff: StaffDep,
    supervision: SupervisionServiceDep,
    category: Annotated[
        SupervisedCategory | None, Query(description="Categoria de l'esdeveniment")
    ] = None,
    starts_from: Annotated[
        IsoDate | None, Query(description="Primer dia d'inici (YYYY-MM-DD, UTC)")
    ] = None,
    starts_to: Annotated[
        IsoDate | None, Query(description="Últim dia d'inici (YYYY-MM-DD, UTC)")
    ] = None,
    # No max_length here: a cursor too long is SUPERVISION_INVALID_CURSOR (the
    # shared decoder checks CURSOR_MAX_LENGTH), not a generic VALIDATION_ERROR.
    cursor: Annotated[
        str | None, Query(description="`next_cursor` de la pàgina anterior")
    ] = None,
    limit: Annotated[
        int, Query(ge=1, le=PAGE_MAX_LIMIT, description="Esdeveniments per pàgina")
    ] = PAGE_DEFAULT_LIMIT,
) -> SupervisedEventPageResponse:
    """Llista una pàgina d'esdeveniments publicats."""
    event_filter = EventFilter(
        category=category, starts_from=starts_from, starts_to=starts_to
    )
    page = await supervision.list_events(event_filter, cursor=cursor, limit=limit)
    return SupervisedEventPageResponse.build(page)
