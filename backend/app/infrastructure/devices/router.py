"""Push devices API: registration of the FCM tokens and an admin test sending."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Response, status

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INSUFFICIENT_ROLE,
    INVALID_SESSION,
    PUSH_UNAVAILABLE,
)
from app.domain.devices.models import PushNotification
from app.domain.users.models import Role, User
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.devices.dependencies import DeviceServiceDep, PushServiceDep
from app.infrastructure.devices.schemas import (
    DeviceResponse,
    PushTestRequest,
    PushTestResponse,
    RegisterDeviceRequest,
    UnregisterDeviceRequest,
)
from app.infrastructure.users.dependencies import UserServiceDep, require_role

router = APIRouter(prefix="/devices", tags=["devices"])
admin_router = APIRouter(prefix="/admin/devices", tags=["admin"])


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_SESSION_ERRORS: dict[int | str, dict[str, Any]] = {
    400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    422: _problem("Dades mal formades (`VALIDATION_ERROR`)."),
    503: _problem(
        f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de "
        "dades no respon (`DATABASE_UNAVAILABLE`)."
    ),
}


@router.post(
    "",
    operation_id="register_device",
    response_model=DeviceResponse,
    status_code=status.HTTP_200_OK,
    summary="Registre d'un dispositiu per a notificacions push",
    description=(
        "Registra (o renova) el token FCM del dispositiu de l'usuari de la sessió. "
        "És idempotent: repetir-lo no duplica res. Si el token era d'un altre "
        "usuari, passa a ser d'aquest."
    ),
    response_description="El registre: identificador i plataforma.",
    responses=_SESSION_ERRORS,
)
async def register_device(
    body: RegisterDeviceRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    devices: DeviceServiceDep,
) -> DeviceResponse:
    """Registra el token push del dispositiu."""
    user = await users.get_profile(session.sub)
    device = await devices.register(user.id, body.token, body.platform)
    return DeviceResponse.build(device)


@router.post(
    "/unregister",
    operation_id="unregister_device",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Baixa d'un dispositiu de les notificacions push",
    description=(
        "Esborra el token FCM de l'usuari de la sessió. És idempotent: un token "
        "desconegut o d'un altre usuari també respon 204."
    ),
    response_description="Dispositiu donat de baixa.",
    responses=_SESSION_ERRORS,
)
async def unregister_device(
    body: UnregisterDeviceRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    devices: DeviceServiceDep,
) -> Response:
    """Dona de baixa el token push del dispositiu."""
    user = await users.get_profile(session.sub)
    await devices.unregister(user.id, body.token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.post(
    "/push-test",
    operation_id="push_test_device",
    response_model=PushTestResponse,
    status_code=status.HTTP_200_OK,
    summary="Push de prova a un usuari (admin)",
    description=(
        "Envia una notificació de prova a tots els dispositius d'un usuari. Un "
        "usuari sense dispositius o inexistent respon `sent: 0`."
    ),
    response_description="Quants dispositius l'han rebut.",
    responses={
        **_SESSION_ERRORS,
        403: _problem(
            f"El rol no és administrador (`{INSUFFICIENT_ROLE}`) o el compte és "
            f"suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
        ),
        503: _problem(
            f"El proveïdor de push no respon (`{PUSH_UNAVAILABLE}`), no es pot "
            f"comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de dades no "
            "respon (`DATABASE_UNAVAILABLE`)."
        ),
    },
)
async def push_test_device(
    body: PushTestRequest,
    _admin: Annotated[User, Depends(require_role(Role.ADMIN))],
    push: PushServiceDep,
) -> PushTestResponse:
    """Envia un push de prova als dispositius d'un usuari."""
    sent = await push.send_to_user(
        body.user_id, PushNotification(title=body.title, body=body.body)
    )
    return PushTestResponse(sent=sent)
