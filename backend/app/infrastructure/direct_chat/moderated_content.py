"""The direct messages as the moderation worker sees them (TG-81, 4/8)."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.moderation.ports import ModeratedContent
from app.infrastructure.direct_chat.tables import DirectMessageRow
from app.infrastructure.persistence.moderated_messages import SqlModeratedMessages


def direct_moderated_content(
    session_factory: async_sessionmaker[AsyncSession],
) -> ModeratedContent:
    return SqlModeratedMessages(
        session_factory, DirectMessageRow, DirectMessageRow.sender_id
    )
