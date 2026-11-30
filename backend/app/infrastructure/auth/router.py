import logging
from typing import Annotated, Any, Literal, Self

from fastapi import APIRouter, Depends, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, field_validator

from app.application.auth.errors import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    IDENTITY_PROVIDER_UNAVAILABLE,
    INVALID_GOOGLE_TOKEN,
    INVALID_SESSION,
    SESSION_UNAVAILABLE,
)
from app.application.devices.device_service import DeviceService
from app.application.shared.errors import ApplicationError
from app.application.users.errors import EMAIL_ALREADY_REGISTERED
from app.application.users.user_service import UserService
from app.domain.auth.models import SessionTokens
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import BEARER, AuthServiceDep
from app.infrastructure.devices.dependencies import DeviceServiceDep
from app.infrastructure.users.dependencies import UserServiceDep

logger = logging.getLogger(__name__)

# Generous for a JWT (about 1 KB), small enough to refuse payloads that exhaust memory.
MAX_TOKEN_LENGTH = 4096

router = APIRouter(prefix="/auth", tags=["auth"])


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


class GoogleLoginRequest(BaseModel):
    id_token: str = Field(
        ...,
        min_length=1,
        max_length=MAX_TOKEN_LENGTH,
        description="ID token que l'app obté de Google (OAuth2 amb PKCE)",
    )
    language: str | None = Field(
        default=None,
        max_length=16,
        description=(
            "Idioma del dispositiu (`ca`, `es` o `en`). Només es desa en crear el "
            "compte; si falta o no és compatible, `ca`."
        ),
    )


class RefreshRequest(BaseModel):
    refresh_token: str = Field(
        ...,
        min_length=1,
        max_length=MAX_TOKEN_LENGTH,
        description="Refresh token vigent de la sessió",
    )


class LogoutRequest(BaseModel):
    device_token: str | None = Field(
        default=None,
        description=(
            "Token FCM d'aquest dispositiu. Si és de l'usuari de la sessió, també "
            "se'n dona de baixa. Un valor inutilitzable s'ignora: el logout no "
            "falla per això."
        ),
    )

    @field_validator("device_token", mode="before")
    @classmethod
    def _ignore_non_text(cls, value: object) -> str | None:
        # The logout never fails for the token: anything that is not text is as
        # if it were not sent (the session is revoked either way).
        return value if isinstance(value, str) else None


class TokenResponse(BaseModel):
    access_token: str = Field(..., description="Token d'accés (JWT) de curta durada")
    refresh_token: str = Field(..., description="Token de renovació (JWT), d'un sol ús")
    token_type: Literal["bearer"] = Field(
        default="bearer", description="Tipus de token; sempre `bearer`"
    )
    expires_in: int = Field(
        ..., description="Segons de vida de l'access token", examples=[900]
    )

    @classmethod
    def from_tokens(cls, tokens: SessionTokens) -> Self:
        return cls(
            access_token=tokens.access_token,
            refresh_token=tokens.refresh_token,
            expires_in=tokens.expires_in,
        )


@router.post(
    "/google",
    operation_id="login_with_google",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Inici de sessió amb Google",
    description=(
        "Valida l'`id_token` de Google i retorna una sessió pròpia del backend "
        "(access i refresh token). El backend no desa cap contrasenya."
    ),
    response_description="La sessió: access token, refresh token i durada.",
    responses={
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        401: _problem(
            f"El token de Google no és vàlid (code `{INVALID_GOOGLE_TOKEN}`)."
        ),
        403: _problem(
            f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat "
            f"(`{ACCOUNT_DELETED}`)."
        ),
        409: _problem(
            f"El correu ja pertany a un altre compte (`{EMAIL_ALREADY_REGISTERED}`)."
        ),
        422: _problem("Cos de la petició incorrecte."),
        503: _problem(
            f"Google no respon (`{IDENTITY_PROVIDER_UNAVAILABLE}`) o no es pot "
            f"desar la sessió (`{SESSION_UNAVAILABLE}`)."
        ),
    },
)
async def login_with_google(
    body: GoogleLoginRequest, service: AuthServiceDep
) -> TokenResponse:
    """Canvia un ID token de Google per una sessió pròpia."""
    return TokenResponse.from_tokens(await service.login(body.id_token, body.language))


@router.post(
    "/refresh",
    operation_id="refresh_session",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    summary="Renovació de la sessió",
    description=(
        "Canvia un refresh token vigent per un parell nou. El refresh anterior "
        "queda revocat: reutilitzar-lo és un error."
    ),
    response_description="El parell nou de tokens.",
    responses={
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        401: _problem(
            f"Refresh token invàlid, caducat o ja utilitzat (code `{INVALID_SESSION}`)."
        ),
        422: _problem("Cos de la petició incorrecte."),
        503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
    },
)
async def refresh_session(
    body: RefreshRequest, service: AuthServiceDep
) -> TokenResponse:
    """Renova la sessió amb un refresh token."""
    return TokenResponse.from_tokens(await service.refresh(body.refresh_token))


@router.post(
    "/logout",
    operation_id="logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Tancament de sessió",
    description=(
        "Revoca la sessió sencera (access i refresh token) a la qual pertany el "
        "token `Bearer`. És idempotent: amb un token caducat, ja revocat, invàlid "
        "o sense token també respon 204. Opcionalment, `device_token` dona també de "
        "baixa aquest dispositiu de les notificacions push (si és de l'usuari de la "
        "sessió); si la baixa falla, el logout igualment respon 204."
    ),
    response_description="Sessió tancada.",
    # The Bearer token is optional here: `{}` lets the schema accept no credentials.
    openapi_extra={"security": [{}]},
    responses={
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        422: _problem("Cos de la petició incorrecte (`VALIDATION_ERROR`)."),
        503: _problem(f"No es pot revocar la sessió (`{SESSION_UNAVAILABLE}`)."),
    },
)
async def logout(
    service: AuthServiceDep,
    users: UserServiceDep,
    devices: DeviceServiceDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(BEARER)],
    body: LogoutRequest | None = None,
) -> None:
    """Tanca la sessió del token que s'envia i, si cal, dona de baixa el push."""
    if credentials is None:
        return
    sub = await service.logout(credentials.credentials)
    if sub is not None and body is not None and body.device_token is not None:
        await _unregister_device(users, devices, sub, body.device_token)


async def _unregister_device(
    users: UserService, devices: DeviceService, sub: str, device_token: str
) -> None:
    """Best effort: the session is already closed and the logout must not fail."""
    try:
        user = await users.get_profile(sub)
    except ApplicationError as exc:
        logger.warning("Device not unregistered on logout: %s", exc.code)
        return
    except Exception as exc:
        # The session is already closed: nothing here may turn the logout into a 5xx.
        logger.warning("Device not unregistered on logout (%s)", type(exc).__name__)
        return
    await devices.unregister_quietly(user.id, device_token)
