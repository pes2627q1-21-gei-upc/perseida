"""Admin operations on the events: a test of the reminder push (TG-75)."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, status

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INSUFFICIENT_ROLE,
    INVALID_SESSION,
    PUSH_UNAVAILABLE,
)
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.users.models import Role, User
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.devices.schemas import PushTestResponse
from app.infrastructure.users.dependencies import require_role

router = APIRouter(prefix="/admin/events", tags=["admin"])


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


def get_event_notification_service(request: Request) -> EventNotificationService:
    # Built once by the lifespan (also when the scheduler is disabled).
    service: EventNotificationService = request.app.state.event_notification_service
    return service


EventNotificationServiceDep = Annotated[
    EventNotificationService, Depends(get_event_notification_service)
]


@router.post(
    "/{event_id}/push-test",
    operation_id="push_test_event",
    response_model=PushTestResponse,
    status_code=status.HTTP_200_OK,
    summary="Push de prova d'un recordatori d'esdeveniment (admin)",
    description=(
        "Envia a l'administrador que fa la crida, i només a ell, el recordatori "
        "de l'esdeveniment, en el seu idioma preferit i amb el temps d'antelació "
        "més proper ja arribat (o 1 dia). No registra res al registre de "
        "lliuraments. Un administrador sense dispositius respon `sent: 0`."
    ),
    response_description="Quants dispositius de l'administrador l'han rebut.",
    responses={
        400: _problem("El cos de la petició no es pot llegir."),
        401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
        403: _problem(
            f"El rol no és administrador (`{INSUFFICIENT_ROLE}`) o el compte és "
            f"suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
        ),
        404: _problem(f"L'esdeveniment no existeix (`{EVENT_NOT_FOUND}`)."),
        422: _problem("L'identificador no és un UUID (`VALIDATION_ERROR`)."),
        503: _problem(
            f"El proveïdor de push no respon (`{PUSH_UNAVAILABLE}`), no es pot "
            f"comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de dades no "
            "respon (`DATABASE_UNAVAILABLE`)."
        ),
    },
)
async def push_test_event(
    event_id: uuid.UUID,
    admin: Annotated[User, Depends(require_role(Role.ADMIN))],
    notifications: EventNotificationServiceDep,
) -> PushTestResponse:
    """Envia el recordatori d'un esdeveniment a l'administrador."""
    sent = await notifications.send_test(event_id, admin.id, admin.preferred_language)
    return PushTestResponse(sent=sent)
