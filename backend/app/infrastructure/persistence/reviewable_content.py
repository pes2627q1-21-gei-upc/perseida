"""What the human review needs from the content of each module (TG-812)."""

import uuid
from typing import Any, Protocol

from pydantic import AwareDatetime
from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.shared.moderation import ModerationStatus, ReviewDecision


class ReviewableContent(Protocol):
    """One kind of content seen from the queue of reviews. Each content module
    implements it, so the moderation infrastructure does not know their tables
    (ADR-0016)."""

    def in_review(self) -> Select[*tuple[Any, ...]]:
        """The versions in review: ``content_id``, ``version``, ``content_text``,
        ``author_id``, ``is_edit`` and ``image_path``."""
        ...

    async def decide(
        self,
        session: AsyncSession,
        content_id: uuid.UUID,
        version: int,
        decision: ReviewDecision,
        *,
        now: AwareDatetime,
    ) -> ModerationStatus:
        """Lock the content and apply ``decision`` inside the transaction of
        ``session``; the effective status after it.

        Raises:
            ConflictError: MODERATION_REVIEW_CONFLICT if the content is gone, is of
                another version or is not in review.
        """
        ...
