"""Port of the content evaluator (TG-101)."""

import uuid
from typing import Protocol

from pydantic import AwareDatetime

from app.domain.moderation.models import (
    ContentKind,
    ContentOutcome,
    ImageEvaluation,
    ModeratedRef,
    ModerationTarget,
    QueueItem,
    ResolvedReview,
    ReviewCursor,
    ReviewPage,
    TextEvaluation,
    Verdict,
)
from app.domain.shared.moderation import ReviewDecision


class ContentEvaluator(Protocol):
    async def evaluate_text(self, text: str) -> TextEvaluation:
        """Evaluate ``text``, sent as received (its length is not checked here).

        A failure is never turned into an ``allow``.

        Raises:
            ValidationError: code MODERATION_REJECTED_INPUT if the content is
                not accepted for evaluation.
            ExternalServiceError: code MODERATION_UNAVAILABLE if no usable
                verdict could be obtained.
        """
        ...

    async def evaluate_image(self, image: bytes) -> ImageEvaluation:
        """Evaluate ``image``, sent as received (size and format are not checked).

        A failure is never turned into an ``allow``.

        Raises:
            ValidationError: code MODERATION_REJECTED_INPUT if the content is
                not accepted for evaluation.
            ExternalServiceError: code MODERATION_UNAVAILABLE if no usable
                verdict could be obtained.
        """
        ...


class ModerationQueue(Protocol):
    """Persistent queue of content versions waiting to be moderated (TG-81).

    Made for a single worker: nothing is locked, so two workers would take the
    same item. It keeps no text and does not know the content tables.
    """

    async def enqueue(
        self, kind: ContentKind, content_id: uuid.UUID, version: int
    ) -> None:
        """Queue a content version; queueing it again changes nothing."""
        ...

    async def claim_next(self) -> QueueItem | None:
        """Oldest item (by arrival) whose ``next_attempt_at`` has passed, or None.

        It does not remove or change the item: until ``complete`` or ``fail`` the
        same item comes out again, so a crash loses nothing.
        """
        ...

    async def complete(self, item_id: int) -> None:
        """Remove a processed item; one that is already gone is ignored."""
        ...

    async def fail(self, item_id: int, next_attempt_at: AwareDatetime) -> None:
        """Count one more attempt of the item and postpone it until
        ``next_attempt_at``; an item that is already gone is ignored."""
        ...


class ModeratedContent(Protocol):
    """The content tables seen from the worker of the queue (TG-81)."""

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        """The content of that version if it still waits for a verdict; None if
        it was deleted, is another version or is already resolved."""
        ...

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: AwareDatetime,
        category: str | None = None,
    ) -> None:
        """Apply ``verdict`` to that version; nothing if it no longer waits.

        A version that waited and is now left for a moderator opens its review
        (once: a repeated verdict keeps the first). ``category`` is the one given
        by the evaluator to a flagged text; None for any other verdict (TG-812)."""
        ...

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        """The author of the content and its effective status (that of the pending
        revision of a post, if it has one); None if the content no longer exists or is
        another version than ``ref``. It lets the author be told the verdict without
        the notifier knowing the tables of any module."""
        ...


class StoredImages(Protocol):
    """Where the worker reads the image of a post from (TG-96, TG-81)."""

    async def read(self, path: str) -> bytes | None:
        """The bytes of a stored image, or None if the file does not exist.

        Raises:
            ExternalServiceError: if the file cannot be read.
        """
        ...


class ApprovedContentListener(Protocol):
    """Told of the content approved by the worker (TG-81) or by a moderator
    (TG-812); best effort."""

    async def approved(self, ref: ModeratedRef) -> None:
        """Content version approved; best effort."""
        ...


class ModerationStatusNotifier(Protocol):
    """Tells the author the verdict of her content (TG-81, TG-812); best effort."""

    async def resolved(self, ref: ModeratedRef) -> None:
        """A verdict or a decision was applied to ``ref``; tell its author the
        effective status, if any is still to tell."""
        ...


class ModerationReviews(Protocol):
    """The reviews a moderator decides (TG-812)."""

    async def page(
        self, kind: ContentKind | None, after: ReviewCursor | None, limit: int
    ) -> ReviewPage:
        """Open reviews still in review at their version, oldest first by
        ``(flagged_at, id)``, of ``kind`` (any if None), after ``after``, at most
        ``limit``; ``next_cursor`` is None on the last page."""
        ...

    async def resolve(
        self,
        review_id: int,
        decision: ReviewDecision,
        *,
        moderator_id: uuid.UUID,
        now: AwareDatetime,
    ) -> ResolvedReview:
        """Apply ``decision`` to the content and close the review, in one
        transaction, by ``moderator_id`` at ``now``.

        Raises:
            NotFoundError: MODERATION_REVIEW_NOT_FOUND if there is no such review.
            ConflictError: MODERATION_REVIEW_CONFLICT if the review is already
                resolved, or its content is gone, is of another version or is no
                longer in review; nothing changes.
        """
        ...
