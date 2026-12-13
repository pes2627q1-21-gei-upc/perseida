"""Human review API (TG-812): moderators and admins decide the flagged content."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, status

from app.application.auth.errors import SESSION_UNAVAILABLE
from app.application.shared.cursor import CURSOR_MAX_LENGTH
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INSUFFICIENT_ROLE,
    INVALID_SESSION,
)
from app.domain.moderation.errors import INVALID_CURSOR, MODERATION_REVIEW_NOT_FOUND
from app.domain.moderation.models import ContentKind, ReviewableKind
from app.domain.shared.moderation import MODERATION_REVIEW_CONFLICT
from app.domain.users.models import Role, User
from app.infrastructure.api.schemas import PROBLEM_CONTENT, ProblemDetails
from app.infrastructure.moderation.dependencies import ModerationReviewServiceDep
from app.infrastructure.moderation.schemas import (
    ModerationReviewPageResponse,
    ModerationReviewResponse,
    ResolvedReviewResponse,
    ResolveReviewRequest,
)
from app.infrastructure.users.dependencies import require_role

admin_router = APIRouter(prefix="/admin/moderation-reviews", tags=["admin"])

# The ids are bigint: a larger number never reaches the database.
_MAX_REVIEW_ID = 2**63 - 1


def _problem(description: str) -> dict[str, Any]:
    return {
        "model": ProblemDetails,
        "description": description,
        "content": PROBLEM_CONTENT,
    }


_UNAUTHORIZED = _problem(f"Sessió absent, invàlida o revocada (`{INVALID_SESSION}`).")
_STAFF_ONLY = _problem(
    f"El rol no és moderador ni administrador (`{INSUFFICIENT_ROLE}`) o el compte "
    f"és suspès (`{ACCOUNT_SUSPENDED}`) o esborrat (`{ACCOUNT_DELETED}`)."
)
_UNAVAILABLE = _problem(
    f"No es pot comprovar la sessió (`{SESSION_UNAVAILABLE}`) o la base de dades "
    "no respon (`DATABASE_UNAVAILABLE`)."
)
_MODERATOR_OR_ADMIN = Depends(require_role(Role.MODERATOR, Role.ADMIN))


@admin_router.get(
    "",
    operation_id="list_moderation_reviews",
    response_model=ModerationReviewPageResponse,
    status_code=status.HTTP_200_OK,
    summary="Cua de revisió de la moderació automàtica",
    description=(
        "Llista el contingut en revisió, del més antic al més nou i paginat per "
        "cursor: per a la pàgina següent, envia `next_cursor` com a `cursor`. "
        "Només moderadors i administradors."
    ),
    response_description="Una pàgina de la cua de revisió.",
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
async def list_moderation_reviews(
    _staff: Annotated[User, _MODERATOR_OR_ADMIN],
    reviews: ModerationReviewServiceDep,
    content_type: Annotated[
        ReviewableKind | None,
        Query(description="Només el contingut d'aquest tipus"),
    ] = None,
    cursor: Annotated[
        str | None,
        Query(
            max_length=CURSOR_MAX_LENGTH,
            description="`next_cursor` de la pàgina anterior",
        ),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=50, description="Revisions per pàgina")] = 20,
) -> ModerationReviewPageResponse:
    """Llista una pàgina de la cua de revisió."""
    page = await reviews.list_reviews(
        content_type=ContentKind(content_type.value)
        if content_type is not None
        else None,
        cursor=cursor,
        limit=limit,
    )
    return ModerationReviewPageResponse(
        items=[ModerationReviewResponse.build(item) for item in page.items],
        next_cursor=page.next_cursor,
    )


@admin_router.patch(
    "/{review_id}",
    operation_id="resolve_moderation_review",
    response_model=ResolvedReviewResponse,
    status_code=status.HTTP_200_OK,
    summary="Aprova o rebutja un contingut en revisió",
    description=(
        "En aprovar, el contingut es publica i es difon com un d'aprovat "
        "automàticament; en rebutjar, no es mostra mai als altres. L'autora rep "
        "l'estat nou. Només moderadors i administradors."
    ),
    response_description="La revisió resolta.",
    responses={
        400: _problem("El cos de la petició no es pot llegir (codificació no vàlida)."),
        401: _UNAUTHORIZED,
        403: _STAFF_ONLY,
        404: _problem(f"La revisió no existeix (`{MODERATION_REVIEW_NOT_FOUND}`)."),
        409: _problem(
            "El contingut ja no està pendent d'aquesta revisió: resolt, esborrat o "
            f"editat (`{MODERATION_REVIEW_CONFLICT}`)."
        ),
        422: _problem(
            "La decisió no és `approve` ni `reject`, o l'identificador o el cos són "
            "mal formats (`VALIDATION_ERROR`)."
        ),
        503: _UNAVAILABLE,
    },
)
async def resolve_moderation_review(
    review_id: Annotated[int, Path(ge=1, le=_MAX_REVIEW_ID)],
    body: ResolveReviewRequest,
    staff: Annotated[User, _MODERATOR_OR_ADMIN],
    reviews: ModerationReviewServiceDep,
) -> ResolvedReviewResponse:
    """Resol una revisió oberta."""
    resolved = await reviews.resolve(review_id, body.decision, staff.id)
    return ResolvedReviewResponse.build(review_id, resolved)
