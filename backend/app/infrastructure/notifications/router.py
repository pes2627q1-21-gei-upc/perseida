from typing import Any

from fastapi import APIRouter, status

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.notifications.errors import (
    NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED,
    NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED,
    NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED,
    NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE,
    NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE,
)
from app.domain.shared.location import Location
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.notifications.dependencies import (
    NotificationPreferenceServiceDep,
)
from app.infrastructure.notifications.schemas import (
    NotificationPreferenceResponse,
    NotificationPreferenceUpdate,
)
from app.infrastructure.users.dependencies import UserServiceDep

router = APIRouter(prefix="/users/me/notification-preferences", tags=["notifications"])

# Notification preferences of the user of the session (TG-74).


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_COMMON: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    500: _problem("Error intern del servidor (`INTERNAL_ERROR`)."),
    503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
}
_INVALID = _problem(
    "Dades no vàlides: `VALIDATION_ERROR` (format, camp per camp) o, com a xarxa "
    f"de seguretat del domini, `{NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED}`, "
    f"`{NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED}`, "
    f"`{NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED}`, "
    f"`{NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE}` o "
    f"`{NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE}`."
)


@router.get(
    "",
    operation_id="get_notification_preferences",
    response_model=NotificationPreferenceResponse,
    status_code=status.HTTP_200_OK,
    summary="Preferències de notificació de l'usuari autenticat",
    description=(
        "Retorna què vol rebre l'usuari de la sessió. Si mai les ha desades, "
        "retorna els valors per defecte (totes les categories, 1 dia abans i "
        "sense ubicació) sense crear res."
    ),
    response_description="Les preferències de notificació.",
    responses=_COMMON,
)
async def get_notification_preferences(
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: NotificationPreferenceServiceDep,
) -> NotificationPreferenceResponse:
    user = await users.get_profile(session.sub)
    return NotificationPreferenceResponse.of(await service.get(user.id))


@router.put(
    "",
    operation_id="replace_notification_preferences",
    response_model=NotificationPreferenceResponse,
    status_code=status.HTTP_200_OK,
    summary="Substitueix les preferències de notificació",
    description=(
        "Desa les preferències de l'usuari de la sessió. Substitueix tot el que "
        "hi havia (no es fusiona) i és idempotent. Sense categories, les "
        "notificacions queden apagades."
    ),
    response_description="Les preferències desades.",
    responses={
        **_COMMON,
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        422: _INVALID,
    },
)
async def replace_notification_preferences(
    payload: NotificationPreferenceUpdate,
    session: CurrentSessionDep,
    users: UserServiceDep,
    service: NotificationPreferenceServiceDep,
) -> NotificationPreferenceResponse:
    user = await users.get_profile(session.sub)
    location = payload.location
    preference = await service.replace(
        user.id,
        categories=payload.categories,
        lead_times=payload.lead_times,
        location=(
            Location(latitude=location.latitude, longitude=location.longitude)
            if location
            else None
        ),
        radius_km=location.radius_km if location else None,
    )
    return NotificationPreferenceResponse.of(preference)
