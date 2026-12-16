import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Path, Query, Response, status
from pydantic import BaseModel, Field

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.follows.errors import INVALID_FOLLOW_CURSOR
from app.application.follows.follow_service import FollowListPage
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
    RATE_LIMITED,
    USER_NOT_FOUND,
)
from app.domain.follows.errors import (
    CANNOT_FOLLOW_SELF,
    FOLLOW_BLOCKED,
    USER_NOT_FOLLOWABLE,
)
from app.infrastructure.api.schemas import ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.follows.dependencies import (
    FollowerNotifierDep,
    FollowServiceDep,
)

router = APIRouter(prefix="/users", tags=["follows"])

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


_SESSION_RESPONSES: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    503: _problem(
        f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de "
        "dades no respon."
    ),
}

# Sent by the proxy, not the API: the `follow_per_ip` zone of
# infra/nginx-proxy-manager/rate-limit.conf limits following and unfollowing.
_RATE_LIMITED = _problem(
    f"Massa peticions (`{RATE_LIMITED}`): més de 600 per minut entre tots els "
    "clients (comptador compartit), amb una ràfega de 100. La capçalera "
    "`Retry-After` indica quants segons cal esperar."
)

_USER_ID = Annotated[uuid.UUID, Path(description="Identificador de l'usuari (UUID).")]


class FollowItemResponse(BaseModel):
    id: str = Field(..., description="Identificador de l'usuari (UUID)")
    display_name: str | None = Field(..., description="Nom del perfil de Google")
    avatar_url: str | None = Field(..., description="Avatar del perfil de Google")
    followed_at: datetime = Field(..., description="Quan es va seguir (UTC)")
    is_following: bool = Field(
        ..., description="Si l'usuari de la sessió segueix aquest usuari"
    )


class FollowPageResponse(BaseModel):
    items: list[FollowItemResponse] = Field(..., description="Usuaris de la pàgina")
    next_cursor: str | None = Field(
        ..., description="Cursor de la pàgina següent; null a l'última"
    )

    @classmethod
    def of(cls, page: FollowListPage) -> FollowPageResponse:
        return cls(
            items=[
                FollowItemResponse(
                    id=str(item.user_id),
                    display_name=item.display_name,
                    avatar_url=item.avatar_url,
                    followed_at=item.followed_at,
                    is_following=item.is_following,
                )
                for item in page.items
            ],
            next_cursor=page.next_cursor,
        )


class FollowingIdsResponse(BaseModel):
    ids: list[str] = Field(
        ..., description="Ids dels usuaris que segueix la sessió, el més nou primer"
    )


_LIMIT = Annotated[int, Query(ge=1, le=100, description="Usuaris per pàgina (1-100).")]
_CURSOR = Annotated[
    str | None,
    Query(
        max_length=256,
        description="`next_cursor` de la pàgina anterior; sense ell, la primera.",
    ),
]


@router.get(
    "/me/following/ids",
    operation_id="list_my_following_ids",
    response_model=FollowingIdsResponse,
    status_code=status.HTTP_200_OK,
    summary="Ids dels usuaris que segueixo",
    description="Retorna tots els ids que segueix l'usuari de la sessió.",
    response_description="Els ids, el seguiment més nou primer.",
    responses=_SESSION_RESPONSES,
)
async def list_my_following_ids(
    session: CurrentSessionDep, service: FollowServiceDep
) -> FollowingIdsResponse:
    """Retorna els ids dels usuaris que segueix la sessió."""
    ids = await service.following_ids(session.sub)
    return FollowingIdsResponse(ids=[str(i) for i in ids])


@router.post(
    "/{user_id}/follow",
    operation_id="follow_user",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Segueix un usuari",
    description="Idempotent: seguir qui ja se segueix també és un èxit.",
    response_description="Seguit.",
    responses={
        **_SESSION_RESPONSES,
        404: _problem(f"L'usuari no existeix o s'ha esborrat (`{USER_NOT_FOUND}`)."),
        422: _problem(
            "`user_id` no és un UUID (`VALIDATION_ERROR`), un mateix "
            f"(`{CANNOT_FOLLOW_SELF}`), un compte suspès o expulsat "
            f"(`{USER_NOT_FOLLOWABLE}`) o un bloqueig (`{FOLLOW_BLOCKED}`)."
        ),
        429: _RATE_LIMITED,
    },
)
async def follow_user(
    user_id: _USER_ID,
    session: CurrentSessionDep,
    service: FollowServiceDep,
    notifier: FollowerNotifierDep,
    background: BackgroundTasks,
) -> Response:
    """Fa que la sessió segueixi l'usuari."""
    follower_id = await service.follow(session.sub, user_id)
    if follower_id is not None and notifier is not None:
        # After the response: following does not wait for FCM (TG-876).
        background.add_task(notifier.new_follower, follower_id, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{user_id}/follow",
    operation_id="unfollow_user",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Deixa de seguir un usuari",
    description="Idempotent: no importa si no se seguia o si l'usuari ja no existeix.",
    response_description="Ja no se segueix.",
    responses={
        **_SESSION_RESPONSES,
        422: _problem("`user_id` no és un UUID (`VALIDATION_ERROR`)."),
        429: _RATE_LIMITED,
    },
)
async def unfollow_user(
    user_id: _USER_ID, session: CurrentSessionDep, service: FollowServiceDep
) -> Response:
    """Fa que la sessió deixi de seguir l'usuari."""
    await service.unfollow(session.sub, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


_LIST_RESPONSES: dict[int | str, dict[str, Any]] = {
    **_SESSION_RESPONSES,
    404: _problem(f"L'usuari no existeix o s'ha esborrat (`{USER_NOT_FOUND}`)."),
    422: _problem(
        f"Cursor invàlid (`{INVALID_FOLLOW_CURSOR}`) o paràmetre invàlid, com un "
        "`limit` fora de 1-100 (`VALIDATION_ERROR`)."
    ),
}


@router.get(
    "/{user_id}/followers",
    operation_id="list_followers",
    response_model=FollowPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Seguidors d'un usuari",
    description="Pàgina per cursor, el seguiment més nou primer.",
    response_description="Una pàgina de seguidors.",
    responses=_LIST_RESPONSES,
)
async def list_followers(
    user_id: _USER_ID,
    session: CurrentSessionDep,
    service: FollowServiceDep,
    limit: _LIMIT = 20,
    cursor: _CURSOR = None,
) -> FollowPageResponse:
    """Retorna els seguidors de l'usuari."""
    page = await service.followers(session.sub, user_id, limit, cursor)
    return FollowPageResponse.of(page)


@router.get(
    "/{user_id}/following",
    operation_id="list_following",
    response_model=FollowPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Usuaris que segueix un usuari",
    description="Pàgina per cursor, el seguiment més nou primer.",
    response_description="Una pàgina d'usuaris seguits.",
    responses=_LIST_RESPONSES,
)
async def list_following(
    user_id: _USER_ID,
    session: CurrentSessionDep,
    service: FollowServiceDep,
    limit: _LIMIT = 20,
    cursor: _CURSOR = None,
) -> FollowPageResponse:
    """Retorna els usuaris que segueix l'usuari."""
    page = await service.following(session.sub, user_id, limit, cursor)
    return FollowPageResponse.of(page)
