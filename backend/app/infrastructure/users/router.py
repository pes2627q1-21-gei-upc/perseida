import uuid
from datetime import datetime
from typing import Any, Self

from fastapi import APIRouter, status
from pydantic import BaseModel, Field

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.follows.follow_service import PublicFollowStats
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
    USER_NOT_FOUND,
)
from app.domain.shared.language import Language
from app.domain.users.models import Role, User
from app.infrastructure.api.schemas import ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.follows.dependencies import FollowServiceDep
from app.infrastructure.users.dependencies import UserServiceDep

router = APIRouter(prefix="/users", tags=["users"])

_PROBLEM_CONTENT: dict[str, Any] = {
    "application/problem+json": {
        "schema": {"$ref": "#/components/schemas/ProblemDetails"}
    }
}


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": _PROBLEM_CONTENT,
    }


class UpdateUserRequest(BaseModel):
    preferred_language: Language = Field(..., description="Nou idioma preferit")


class UserResponse(BaseModel):
    id: str = Field(..., description="Identificador intern de l'usuari (UUID)")
    email: str = Field(..., description="Correu del compte de Google")
    display_name: str | None = Field(..., description="Nom del perfil de Google")
    avatar_url: str | None = Field(..., description="Avatar del perfil de Google")
    preferred_language: Language = Field(..., description="Idioma preferit")
    role: Role = Field(..., description="Rol de l'usuari")
    created_at: datetime = Field(..., description="Data d'alta del compte (UTC)")

    @classmethod
    def from_user(cls, user: User) -> Self:
        return cls(
            id=str(user.id),
            email=user.email,
            display_name=user.display_name,
            avatar_url=user.avatar_url,
            preferred_language=user.preferred_language,
            role=user.role,
            created_at=user.created_at,
        )


class PublicUserResponse(BaseModel):
    id: str = Field(..., description="Identificador de l'usuari (UUID)")
    display_name: str | None = Field(..., description="Nom del perfil de Google")
    avatar_url: str | None = Field(..., description="Avatar del perfil de Google")
    created_at: datetime = Field(..., description="Data d'alta del compte (UTC)")
    followers_count: int = Field(..., description="Seguidors (només comptes actius)")
    following_count: int = Field(..., description="Seguits (només comptes actius)")
    is_following: bool = Field(
        ..., description="Si l'usuari de la sessió segueix aquest usuari"
    )

    @classmethod
    def from_user(cls, user: User, stats: PublicFollowStats) -> Self:
        return cls(
            id=str(user.id),
            display_name=user.display_name,
            avatar_url=user.avatar_url,
            created_at=user.created_at,
            followers_count=stats.followers_count,
            following_count=stats.following_count,
            is_following=stats.is_following,
        )


@router.get(
    "/me",
    operation_id="get_current_user",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    summary="Perfil de l'usuari autenticat",
    description="Retorna les dades de l'usuari propietari de la sessió.",
    response_description="El perfil de l'usuari.",
    responses={
        401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
        403: _problem(
            f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat "
            f"(`{ACCOUNT_DELETED}`)."
        ),
        503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
    },
)
async def get_current_user(
    session: CurrentSessionDep, service: UserServiceDep
) -> UserResponse:
    """Retorna el perfil de l'usuari de la sessió."""
    return UserResponse.from_user(await service.get_profile(session.sub))


@router.patch(
    "/me",
    operation_id="update_current_user",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    summary="Actualitza l'usuari autenticat",
    description="Canvia l'idioma preferit de l'usuari propietari de la sessió.",
    response_description="El perfil actualitzat.",
    responses={
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
        403: _problem(
            f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat "
            f"(`{ACCOUNT_DELETED}`)."
        ),
        422: _problem("Cos de la petició invàlid (`VALIDATION_ERROR`)."),
        503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
    },
)
async def update_current_user(
    body: UpdateUserRequest, session: CurrentSessionDep, service: UserServiceDep
) -> UserResponse:
    """Canvia l'idioma preferit de l'usuari de la sessió."""
    user = await service.update_language(session.sub, body.preferred_language)
    return UserResponse.from_user(user)


@router.get(
    "/{user_id}",
    operation_id="get_public_user",
    response_model=PublicUserResponse,
    status_code=status.HTTP_200_OK,
    summary="Perfil públic d'un usuari",
    description=(
        "Retorna les dades públiques d'un usuari (sense correu, idioma ni rol), "
        "amb els seus seguidors i seguits i si la sessió el segueix. "
        "Requereix sessió."
    ),
    response_description="El perfil públic de l'usuari.",
    responses={
        401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
        403: _problem(
            f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat "
            f"(`{ACCOUNT_DELETED}`)."
        ),
        404: _problem(f"L'usuari no existeix o s'ha esborrat (`{USER_NOT_FOUND}`)."),
        422: _problem("`user_id` no és un UUID (`VALIDATION_ERROR`)."),
        503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
    },
)
async def get_public_user(
    user_id: uuid.UUID,
    session: CurrentSessionDep,
    service: UserServiceDep,
    follows: FollowServiceDep,
) -> PublicUserResponse:
    """Retorna el perfil públic d'un usuari, amb els seus comptadors de seguiments."""
    viewer_id, user = await service.get_public_profile_for_viewer(session.sub, user_id)
    return PublicUserResponse.from_user(
        user, await follows.public_stats(viewer_id, user_id)
    )
