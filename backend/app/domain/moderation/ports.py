"""Port of the content evaluator (TG-101)."""

import uuid
from typing import Protocol

from pydantic import AwareDatetime

from app.domain.moderation.models import (
    ContentKind,
    ImageEvaluation,
    QueueItem,
    TextEvaluation,
)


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
