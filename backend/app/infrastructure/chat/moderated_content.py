"""The chat messages as the moderation worker sees them (TG-81, 4/8)."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.moderation.ports import ModeratedContent
from app.infrastructure.chat.tables import ChatMessageRow
from app.infrastructure.persistence.moderated_messages import SqlModeratedMessages


def chat_moderated_content(
    session_factory: async_sessionmaker[AsyncSession],
) -> ModeratedContent:
    return SqlModeratedMessages(
        session_factory, ChatMessageRow, ChatMessageRow.author_id
    )
