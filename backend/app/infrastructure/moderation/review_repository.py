"""The queue of reviews and the decisions of the moderators (TG-812)."""

import uuid
from collections.abc import Mapping

from pydantic import AwareDatetime
from sqlalchemy import and_, literal, select, tuple_, union_all
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.errors import MODERATION_REVIEW_NOT_FOUND
from app.domain.moderation.models import (
    ContentKind,
    ModeratedRef,
    ResolvedReview,
    ReviewCursor,
    ReviewItem,
    ReviewPage,
)
from app.domain.shared.errors import ConflictError, NotFoundError
from app.domain.shared.moderation import MODERATION_REVIEW_CONFLICT, ReviewDecision
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.persistence.moderation_review import ModerationReviewRow
from app.infrastructure.persistence.reviewable_content import ReviewableContent
from app.infrastructure.users.tables import UserRow


class SqlModerationReviews:
    """Implements ``ModerationReviews`` in PostgreSQL. The content tables are seen
    through one ``ReviewableContent`` per kind, composed in ``app.main``."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        content: Mapping[ContentKind, ReviewableContent],
    ) -> None:
        self._session_factory = session_factory
        self._content = dict(content)

    async def page(
        self, kind: ContentKind | None, after: ReviewCursor | None, limit: int
    ) -> ReviewPage:
        selects = [
            content.in_review().add_columns(
                literal(of_kind.value).label("content_type")
            )
            for of_kind, content in self._content.items()
            if kind is None or of_kind is kind
        ]
        if not selects:
            return ReviewPage(items=[], next_cursor=None)
        current = union_all(*selects).subquery("in_review")
        review = ModerationReviewRow
        # The join leaves out the reviews whose content is gone, is of another
        # version or is no longer in review.
        statement = (
            select(
                review,
                current.c.content_text,
                current.c.author_id,
                current.c.is_edit,
                current.c.image_path,
                col(UserRow.display_name),
            )
            .join(
                current,
                and_(
                    current.c.content_type == col(review.content_type),
                    current.c.content_id == col(review.content_id),
                    current.c.version == col(review.version),
                ),
            )
            .join(UserRow, col(UserRow.id) == current.c.author_id)
            .where(col(review.decision).is_(None))
            .order_by(col(review.flagged_at), col(review.id))
            .limit(limit + 1)
        )
        if after is not None:
            statement = statement.where(
                tuple_(col(review.flagged_at), col(review.id))
                > tuple_(after.flagged_at, after.id)
            )
        with database_errors():
            async with self._session_factory() as session:
                records = (await session.execute(statement)).all()
        items = [
            ReviewItem(
                id=row.id,
                kind=ContentKind(row.content_type),
                content_id=row.content_id,
                version=row.version,
                text=content_text,
                category=row.category,
                author_id=author_id,
                author_name=author_name,
                flagged_at=row.flagged_at,
                is_edit=is_edit,
                image_path=image_path,
            )
            for (
                row,
                content_text,
                author_id,
                is_edit,
                image_path,
                author_name,
            ) in records[:limit]
        ]
        next_cursor = None
        if len(records) > limit:
            next_cursor = ReviewCursor(flagged_at=items[-1].flagged_at, id=items[-1].id)
        return ReviewPage(items=items, next_cursor=next_cursor)

    async def resolve(
        self,
        review_id: int,
        decision: ReviewDecision,
        *,
        moderator_id: uuid.UUID,
        now: AwareDatetime,
    ) -> ResolvedReview:
        with database_errors():
            async with self._session_factory() as session, session.begin():
                # Locked first, then the content: a second decision waits here.
                review = await session.get(
                    ModerationReviewRow, review_id, with_for_update=True
                )
                if review is None:
                    raise NotFoundError(
                        MODERATION_REVIEW_NOT_FOUND,
                        f"Review {review_id} does not exist",
                    )
                if review.decision is not None:
                    raise ConflictError(
                        MODERATION_REVIEW_CONFLICT, "The review is already resolved"
                    )
                ref = ModeratedRef(
                    kind=ContentKind(review.content_type),
                    content_id=review.content_id,
                    version=review.version,
                )
                status = await self._content[ref.kind].decide(
                    session, ref.content_id, ref.version, decision, now=now
                )
                review.decision = decision.value
                review.resolved_by = moderator_id
                review.resolved_at = now
        return ResolvedReview(ref=ref, status=status)
