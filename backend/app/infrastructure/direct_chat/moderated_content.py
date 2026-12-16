"""The direct messages as the moderation worker (TG-81, 4/8) and the human review
(TG-812) see them."""

import uuid

from pydantic import AwareDatetime
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.ports import ModeratedContent
from app.domain.shared.moderation import ModerationStatus, ReviewDecision
from app.infrastructure.direct_chat.tables import (
    DirectMessageOutboxRow,
    DirectMessageRow,
)
from app.infrastructure.persistence.moderated_messages import (
    SqlModeratedMessages,
    SqlReviewedMessages,
)
from app.infrastructure.persistence.reviewable_content import ReviewableContent


def direct_moderated_content(
    session_factory: async_sessionmaker[AsyncSession],
) -> ModeratedContent:
    return SqlModeratedMessages(
        session_factory, DirectMessageRow, DirectMessageRow.sender_id
    )


class _ReviewedDirectMessages(SqlReviewedMessages):
    """An approved message goes back to the outbox, which had closed it without
    delivering it; the dispatcher delivers it with its usual checks."""

    async def decide(
        self,
        session: AsyncSession,
        content_id: uuid.UUID,
        version: int,
        decision: ReviewDecision,
        *,
        now: AwareDatetime,
    ) -> ModerationStatus:
        status = await super().decide(session, content_id, version, decision, now=now)
        if status is ModerationStatus.APPROVED:
            await session.execute(
                update(DirectMessageOutboxRow)
                .where(col(DirectMessageOutboxRow.message_id) == content_id)
                .values(delivered_at=None, attempts=0)
            )
        return status


def direct_reviewable_content() -> ReviewableContent:
    return _ReviewedDirectMessages(DirectMessageRow, DirectMessageRow.sender_id)
