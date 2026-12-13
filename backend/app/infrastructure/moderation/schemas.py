"""Request and response bodies of the human review API (TG-812)."""

import uuid
from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.domain.moderation.models import ContentKind, ResolvedReview, ReviewItem
from app.domain.shared.moderation import ModerationStatus, ReviewDecision


class ReviewAuthorResponse(BaseModel):
    id: uuid.UUID = Field(..., description="Identificador de l'autora")
    display_name: str | None = Field(..., description="Nom visible; `null` si no en té")


class ModerationReviewResponse(BaseModel):
    id: int = Field(..., description="Identificador de la revisió")
    content_type: ContentKind = Field(..., description="Tipus de contingut")
    content_id: uuid.UUID = Field(..., description="Identificador del contingut")
    version: int = Field(..., description="Versió del contingut en revisió")
    text: str = Field(
        ...,
        description=(
            "Text en revisió (en una publicació editada, el de l'edició). Text pla; "
            "el client no l'ha de renderitzar com a HTML."
        ),
    )
    category: str | None = Field(
        ..., description="Categoria de la moderació automàtica; `null` si no en té"
    )
    author: ReviewAuthorResponse
    flagged_at: AwareDatetime = Field(..., description="Quan ha entrat a revisió")
    is_edit: bool = Field(..., description="És l'edició d'una publicació ja aprovada")
    image_url: str | None = Field(
        ..., description="URL relativa de la imatge en revisió; `null` si no en té"
    )

    @classmethod
    def build(cls, item: ReviewItem) -> Self:
        return cls(
            id=item.id,
            content_type=item.kind,
            content_id=item.content_id,
            version=item.version,
            text=item.text,
            category=item.category,
            author=ReviewAuthorResponse(
                id=item.author_id, display_name=item.author_name
            ),
            flagged_at=item.flagged_at,
            is_edit=item.is_edit,
            image_url=None if item.image_path is None else f"/media/{item.image_path}",
        )


class ModerationReviewPageResponse(BaseModel):
    items: list[ModerationReviewResponse] = Field(
        ..., description="De la més antiga a la més nova"
    )
    next_cursor: str | None = Field(
        ..., description="Cursor opac de la pàgina següent; `null` si no n'hi ha més"
    )


class ResolveReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: ReviewDecision = Field(
        ..., description="`approve` (aprovar) o `reject` (rebutjar), definitiva"
    )


class ResolvedReviewResponse(BaseModel):
    id: int = Field(..., description="Identificador de la revisió")
    content_type: ContentKind = Field(..., description="Tipus de contingut")
    content_id: uuid.UUID = Field(..., description="Identificador del contingut")
    version: int = Field(..., description="Versió del contingut decidida")
    moderation_status: ModerationStatus = Field(
        ..., description="Estat de moderació d'aquesta versió després de la decisió"
    )

    @classmethod
    def build(cls, review_id: int, resolved: ResolvedReview) -> Self:
        return cls(
            id=review_id,
            content_type=resolved.ref.kind,
            content_id=resolved.ref.content_id,
            version=resolved.ref.version,
            moderation_status=resolved.status,
        )
