"""The chat messages as the moderation worker (TG-81, 4/8) and the human review
(TG-812) see them."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.moderation.ports import ModeratedContent
from app.infrastructure.chat.tables import ChatMessageRow
from app.infrastructure.persistence.moderated_messages import (
    SqlModeratedMessages,
    SqlReviewedMessages,
)
from app.infrastructure.persistence.reviewable_content import ReviewableContent


def chat_moderated_content(
    session_factory: async_sessionmaker[AsyncSession],
) -> ModeratedContent:
    return SqlModeratedMessages(
        session_factory, ChatMessageRow, ChatMessageRow.author_id
    )


def chat_reviewable_content() -> ReviewableContent:
    return SqlReviewedMessages(ChatMessageRow, ChatMessageRow.author_id)
