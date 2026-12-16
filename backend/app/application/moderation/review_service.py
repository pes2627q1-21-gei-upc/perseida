"""Human review of the content flagged by moderation (TG-812)."""

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict

from app.application.shared.cursor import decode_int_cursor, encode_int_cursor
from app.domain.moderation.errors import INVALID_CURSOR
from app.domain.moderation.models import (
    ContentKind,
    ModeratedRef,
    ResolvedReview,
    ReviewCursor,
    ReviewItem,
)
from app.domain.moderation.ports import (
    ApprovedContentListener,
    ModerationReviews,
    ModerationStatusNotifier,
)
from app.domain.shared.moderation import ReviewDecision

logger = logging.getLogger(__name__)

MAX_PAGE_SIZE = 50


def _utc_now() -> datetime:
    return datetime.now(UTC)


class ReviewServicePage(BaseModel):
    """A page of reviews with an opaque string cursor for the next page."""

    model_config = ConfigDict(frozen=True)

    items: list[ReviewItem]
    next_cursor: str | None = None


class ModerationReviewService:
    """Lists the queue of reviews and resolves them. After a decision, best
    effort: an approval is told to ``listener`` and the author always to
    ``notifier``. Logs carry no content: ids, kind and decision only."""

    def __init__(
        self,
        reviews: ModerationReviews,
        listener: ApprovedContentListener,
        notifier: ModerationStatusNotifier,
        *,
        now: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._reviews = reviews
        self._listener = listener
        self._notifier = notifier
        self._now = now

    async def list_reviews(
        self,
        *,
        content_type: ContentKind | None = None,
        cursor: str | None = None,
        limit: int = 20,
    ) -> ReviewServicePage:
        """Reviews still open, oldest first, cursor-paginated.

        Raises:
            ValidationError: INVALID_CURSOR for a cursor the API did not give.
        """
        after = None
        if cursor is not None:
            flagged_at, id_ = decode_int_cursor(cursor, INVALID_CURSOR)
            after = ReviewCursor(flagged_at=flagged_at, id=id_)
        page = await self._reviews.page(
            content_type, after, max(1, min(limit, MAX_PAGE_SIZE))
        )
        next_cursor = (
            encode_int_cursor(page.next_cursor.flagged_at, page.next_cursor.id)
            if page.next_cursor is not None
            else None
        )
        return ReviewServicePage(items=page.items, next_cursor=next_cursor)

    async def resolve(
        self, review_id: int, decision: ReviewDecision, moderator_id: uuid.UUID
    ) -> ResolvedReview:
        """Decide a review.

        Raises:
            NotFoundError: MODERATION_REVIEW_NOT_FOUND.
            ConflictError: MODERATION_REVIEW_CONFLICT; nobody is told.
        """
        resolved = await self._reviews.resolve(
            review_id, decision, moderator_id=moderator_id, now=self._now()
        )
        ref = resolved.ref
        logger.info(
            "moderation review resolved: review_id=%s kind=%s content_id=%s "
            "decision=%s moderator_id=%s",
            review_id,
            ref.kind.value,
            ref.content_id,
            decision.value,
            moderator_id,
        )
        # By the decision, not the status: a rejected post revision leaves the post
        # approved with its old text, and there is nothing new to announce.
        if decision is ReviewDecision.APPROVE:
            await self._tell_approved(ref)
        await self._tell_author(ref)
        return resolved

    async def _tell_approved(self, ref: ModeratedRef) -> None:
        try:
            await self._listener.approved(ref)
        except Exception as error:
            logger.warning(
                "approved content not announced: kind=%s content_id=%s error=%s",
                ref.kind.value,
                ref.content_id,
                type(error).__name__,
            )

    async def _tell_author(self, ref: ModeratedRef) -> None:
        try:
            await self._notifier.resolved(ref)
        except Exception as error:
            logger.warning(
                "moderation status not told: kind=%s content_id=%s error=%s",
                ref.kind.value,
                ref.content_id,
                type(error).__name__,
            )
