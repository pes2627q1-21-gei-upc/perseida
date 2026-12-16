"""Reports API: any session reports a content; moderators and admins review them."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, status

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INSUFFICIENT_ROLE,
    INVALID_SESSION,
)
from app.domain.reports.errors import (
    ALREADY_REPORTED,
    CANNOT_REPORT_OWN_CONTENT,
    INVALID_CURSOR,
    REPORT_ALREADY_RESOLVED,
    REPORT_DETAILS_MAX_LENGTH,
    REPORT_DETAILS_TOO_LONG,
    REPORT_NOT_FOUND,
    REPORTED_CONTENT_NOT_FOUND,
)
from app.domain.reports.models import ReportedContentType, ReportStatus
from app.domain.users.models import Role, User
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.reports.dependencies import ReportServiceDep
from app.infrastructure.reports.schemas import (
    CreateReportRequest,
    ReportPageResponse,
    ReportResponse,
    ResolveReportRequest,
)
from app.infrastructure.users.dependencies import UserServiceDep, require_role

router = APIRouter(prefix="/reports", tags=["reports"])
admin_router = APIRouter(prefix="/admin/reports", tags=["admin"])


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_UNREADABLE_BODY = _problem(
    "El cos de la petició no es pot llegir (codificació no vàlida)."
)
_UNAUTHORIZED = _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`).")
_UNAVAILABLE = _problem(
    f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de dades "
    "no respon (`DATABASE_UNAVAILABLE`)."
)
_REPORT_NOT_FOUND = _problem(f"La denúncia no existeix (`{REPORT_NOT_FOUND}`).")
_STAFF_ONLY = _problem(
    f"El rol no és moderador ni administrador (`{INSUFFICIENT_ROLE}`) o el compte "
    f"és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
)
_MODERATOR_OR_ADMIN = Depends(require_role(Role.MODERATOR, Role.ADMIN))
# Sent by the API (TG-786): per-user limit on reporting content.
_REPORT_RATE_LIMITED = _problem(
    "Massa denúncies (`RATE_LIMITED`): per defecte, més de 5 per usuària cada "
    "60 s (configurable amb `REPORTS_WRITE_RATE_LIMIT` i "
    "`REPORTS_WRITE_RATE_LIMIT_WINDOW_SECONDS`). La capçalera `Retry-After` "
    "indica quants segons cal esperar."
) | {
    "headers": {
        "Retry-After": {
            "description": "Segons que cal esperar abans de tornar a denunciar.",
            "schema": {"type": "integer"},
        }
    }
}


@router.post(
    "",
    operation_id="create_report",
    response_model=ReportResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Denuncia un contingut",
    description=(
        "Denuncia un missatge de xat, un missatge directe, una sortida o una "
        "publicació d'una altra usuària. Queda pendent de revisió. Un missatge "
        "directe només el pot denunciar qui és a la conversa, i un missatge de xat "
        "qui està subscrita a l'esdeveniment o participa a la sortida; per a la "
        "resta, és com si no existís."
    ),
    response_description="La denúncia creada, pendent de revisió.",
    responses={
        400: _UNREADABLE_BODY,
        401: _UNAUTHORIZED,
        403: _problem(
            f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat "
            f"(`{ACCOUNT_DELETED}`)."
        ),
        404: _problem(
            f"El contingut no existeix o no el pots veure "
            f"(`{REPORTED_CONTENT_NOT_FOUND}`)."
        ),
        409: _problem(f"Ja has denunciat aquest contingut (`{ALREADY_REPORTED}`)."),
        422: _problem(
            f"El contingut és propi (`{CANNOT_REPORT_OWN_CONTENT}`), els detalls "
            f"passen de {REPORT_DETAILS_MAX_LENGTH} caràcters "
            f"(`{REPORT_DETAILS_TOO_LONG}`) o el cos és mal format "
            "(`VALIDATION_ERROR`)."
        ),
        429: _REPORT_RATE_LIMITED,
        503: _UNAVAILABLE,
    },
)
async def create_report(
    body: CreateReportRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    reports: ReportServiceDep,
) -> ReportResponse:
    """Crea la denúncia de la usuària de la sessió."""
    user = await users.get_profile(session.sub)
    report = await reports.create_report(
        user.id, body.content_type, body.content_id, body.reason, body.details
    )
    return ReportResponse.build(report)


@admin_router.get(
    "",
    operation_id="list_reports",
    response_model=ReportPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Cua de denúncies (moderació)",
    description=(
        "Llista les denúncies d'un estat (per defecte, les pendents), de la més "
        "antiga a la més nova i paginades per cursor: per a la pàgina següent, "
        "envia `next_cursor` com a `cursor`. Només moderadors i administradors."
    ),
    response_description="Una pàgina de denúncies.",
    responses={
        401: _UNAUTHORIZED,
        403: _STAFF_ONLY,
        422: _problem(
            f"Cursor invàlid (`{INVALID_CURSOR}`) o filtre fora de rang "
            "(`VALIDATION_ERROR`)."
        ),
        503: _UNAVAILABLE,
    },
)
async def list_reports(
    _staff: Annotated[User, _MODERATOR_OR_ADMIN],
    reports: ReportServiceDep,
    report_status: Annotated[
        ReportStatus, Query(alias="status", description="Estat de les denúncies")
    ] = ReportStatus.pending,
    content_type: Annotated[
        ReportedContentType | None,
        Query(description="Només les denúncies d'aquest tipus de contingut"),
    ] = None,
    cursor: Annotated[
        str | None,
        Query(max_length=256, description="`next_cursor` de la pàgina anterior"),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=50, description="Denúncies per pàgina")] = 20,
) -> ReportPageResponse:
    """Llista una pàgina de la cua de denúncies."""
    page = await reports.list_reports(
        status=report_status, content_type=content_type, cursor=cursor, limit=limit
    )
    return ReportPageResponse(
        items=[ReportResponse.build(r) for r in page.reports],
        next_cursor=page.next_cursor,
    )


@admin_router.patch(
    "/{report_id}",
    operation_id="resolve_report",
    response_model=ReportResponse,
    status_code=status.HTTP_200_OK,
    summary="Resol una denúncia (moderació)",
    description=(
        "Marca una denúncia pendent com a revisada o descartada. No toca el "
        "contingut ni la denunciant. Només moderadors i administradors."
    ),
    response_description="La denúncia resolta.",
    responses={
        400: _UNREADABLE_BODY,
        401: _UNAUTHORIZED,
        403: _STAFF_ONLY,
        404: _REPORT_NOT_FOUND,
        409: _problem(f"La denúncia ja està resolta (`{REPORT_ALREADY_RESOLVED}`)."),
        422: _problem(
            "La resolució no és `reviewed` ni `dismissed`, o l'identificador o el "
            "cos són mal formats (`VALIDATION_ERROR`)."
        ),
        503: _UNAVAILABLE,
    },
)
async def resolve_report(
    report_id: uuid.UUID,
    body: ResolveReportRequest,
    staff: Annotated[User, _MODERATOR_OR_ADMIN],
    reports: ReportServiceDep,
) -> ReportResponse:
    """Resol una denúncia pendent."""
    report = await reports.resolve_report(report_id, body.resolution(), staff.id)
    return ReportResponse.build(report)
