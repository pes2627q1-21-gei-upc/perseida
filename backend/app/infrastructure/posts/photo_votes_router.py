import uuid
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.domain.posts.errors import (
    PHOTO_VOTE_NO_IMAGE,
    PHOTO_VOTE_OWN_POST,
    PHOTO_VOTE_WRONG_EVENT,
    POST_NOT_FOUND,
)
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.auth.dependencies import CurrentSessionDep
from app.infrastructure.posts.dependencies import (
    PhotoVoteNotifierDep,
    PhotoVoteServiceDep,
)
from app.infrastructure.posts.router import PostResponse
from app.infrastructure.users.dependencies import UserServiceDep

# Vote for the best photo of an event (TG-67). Every endpoint needs a session; the
# voter is always the session user, never a field of the body.
router = APIRouter(tags=["posts"])


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_SESSION_ERRORS: dict[int | str, dict[str, Any]] = {
    401: _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`)."),
    403: _problem(
        f"El compte és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
    ),
    503: _problem(f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`)."),
}
_EVENT_NOT_FOUND = _problem("L'esdeveniment no existeix (`EVENT_NOT_FOUND`).")


class PhotoVoteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    post_id: uuid.UUID = Field(..., description="Publicació amb foto que es vota")


class BestPhotoResponse(BaseModel):
    post: PostResponse | None = Field(
        ...,
        description=(
            "La publicació amb la foto més votada (la més antiga si hi ha empat), "
            "amb els seus vots; `null` si cap foto no té vots."
        ),
    )


@router.put(
    "/events/{event_id}/photo-vote",
    operation_id="vote_event_photo",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Vota la millor foto d'un esdeveniment",
    description=(
        "Desa el vot de la usuària de la sessió. Té un vot per esdeveniment: si ja "
        "n'havia votat una altra, el vot s'hi mou. Tornar a votar la mateixa foto no "
        "canvia res."
    ),
    response_description="Vot desat.",
    response_class=Response,
    responses={
        **_SESSION_ERRORS,
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        404: _problem(
            "L'esdeveniment no existeix (`EVENT_NOT_FOUND`), o la publicació no "
            f"existeix o està oculta (`{POST_NOT_FOUND}`)."
        ),
        422: _problem(
            f"La publicació és d'un altre esdeveniment (`{PHOTO_VOTE_WRONG_EVENT}`), "
            f"no té foto (`{PHOTO_VOTE_NO_IMAGE}`) o és de la usuària "
            f"(`{PHOTO_VOTE_OWN_POST}`), o el cos és mal format (`VALIDATION_ERROR`)."
        ),
    },
)
async def vote_event_photo(
    event_id: uuid.UUID,
    body: PhotoVoteRequest,
    session: CurrentSessionDep,
    users: UserServiceDep,
    votes: PhotoVoteServiceDep,
    notifier: PhotoVoteNotifierDep,
    background: BackgroundTasks,
) -> None:
    """Vota una foto de l'esdeveniment."""
    user = await users.get_profile(session.sub)
    author_id = await votes.vote(event_id, user.id, body.post_id)
    if author_id is not None and notifier is not None:
        # After the response: voting does not wait for FCM (TG-877).
        background.add_task(notifier.new_vote, user.id, author_id, event_id)


@router.delete(
    "/events/{event_id}/photo-vote",
    operation_id="withdraw_event_photo_vote",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Retira el vot de la millor foto",
    description=(
        "Treu el vot de la usuària en l'esdeveniment; si no en tenia, no fa res."
    ),
    response_description="Vot retirat.",
    response_class=Response,
    responses={
        **_SESSION_ERRORS,
        404: _EVENT_NOT_FOUND,
        422: _problem("Identificador mal format (`VALIDATION_ERROR`)."),
    },
)
async def withdraw_event_photo_vote(
    event_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    votes: PhotoVoteServiceDep,
) -> None:
    """Retira el vot."""
    user = await users.get_profile(session.sub)
    await votes.withdraw(event_id, user.id)


@router.get(
    "/events/{event_id}/best-photo",
    operation_id="get_event_best_photo",
    response_model=BestPhotoResponse,
    summary="Millor foto d'un esdeveniment",
    description=(
        "La foto amb més vots; si n'hi ha diverses empatades, la més antiga. Les "
        "publicacions ocultes per moderació no compten."
    ),
    response_description="La millor foto, o `null`.",
    responses={
        **_SESSION_ERRORS,
        404: _EVENT_NOT_FOUND,
        422: _problem("Identificador mal format (`VALIDATION_ERROR`)."),
    },
)
async def get_event_best_photo(
    event_id: uuid.UUID,
    session: CurrentSessionDep,
    users: UserServiceDep,
    votes: PhotoVoteServiceDep,
) -> BestPhotoResponse:
    """Retorna la millor foto."""
    user = await users.get_profile(session.sub)
    best = await votes.best_photo(event_id, user.id)
    if best is None:
        return BestPhotoResponse(post=None)
    return BestPhotoResponse(post=PostResponse.build(best.post, user.id, best.tally))
