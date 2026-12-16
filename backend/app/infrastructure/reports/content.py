import uuid
from typing import Any

from sqlalchemy import Select, Update, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.reports.models import ReportedContent, ReportedContentType
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.chat.tables import ChatMessageRow, ChatRoomRow
from app.infrastructure.direct_chat.tables import (
    DirectConversationRow,
    DirectMessageRow,
)
from app.infrastructure.events.tables import EventSubscriptionRow
from app.infrastructure.outings.tables import OutingParticipantRow, OutingRow
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.posts.tables import PostRow

# Every statement selects the author first and then the texts of the excerpt; a
# post adds its image path last (TG-741).
_Lookup = Select[*tuple[Any, ...]]


def _chat_message(content_id: uuid.UUID, reporter_id: uuid.UUID) -> _Lookup:
    # The same access as the chat itself: the subscribers of the event or the
    # participants of the outing see the room, and the room of a hidden outing
    # (TG-740) is seen by no one. For anyone else the message does not exist (the
    # same answer as an id that was never used).
    subscribed = exists().where(
        col(EventSubscriptionRow.event_id) == col(ChatRoomRow.event_id),
        col(EventSubscriptionRow.user_id) == reporter_id,
    )
    participating = exists().where(
        col(OutingParticipantRow.outing_id) == col(ChatRoomRow.outing_id),
        col(OutingParticipantRow.user_id) == reporter_id,
        exists().where(
            col(OutingRow.id) == col(ChatRoomRow.outing_id),
            col(OutingRow.hidden_at).is_(None),
        ),
    )
    return (
        select(col(ChatMessageRow.author_id), col(ChatMessageRow.text))
        .join(ChatRoomRow, col(ChatRoomRow.id) == col(ChatMessageRow.room_id))
        .where(col(ChatMessageRow.id) == content_id, or_(subscribed, participating))
    )


def _direct_message(content_id: uuid.UUID, reporter_id: uuid.UUID) -> _Lookup:
    # Only the two people of the conversation see the message: for anyone else it
    # does not exist (the same answer as an id that was never used).
    return (
        select(col(DirectMessageRow.sender_id), col(DirectMessageRow.text))
        .join(
            DirectConversationRow,
            col(DirectConversationRow.id) == col(DirectMessageRow.conversation_id),
        )
        .where(
            col(DirectMessageRow.id) == content_id,
            or_(
                col(DirectConversationRow.user_a_id) == reporter_id,
                col(DirectConversationRow.user_b_id) == reporter_id,
            ),
        )
    )


def _outing(content_id: uuid.UUID, reporter_id: uuid.UUID) -> _Lookup:
    return select(
        col(OutingRow.author_id), col(OutingRow.title), col(OutingRow.description)
    ).where(col(OutingRow.id) == content_id)


def _post(content_id: uuid.UUID, reporter_id: uuid.UUID) -> _Lookup:
    return select(
        col(PostRow.user_id), col(PostRow.text), col(PostRow.image_path)
    ).where(col(PostRow.id) == content_id)


_LOOKUPS = {
    ReportedContentType.chat_message: _chat_message,
    ReportedContentType.direct_message: _direct_message,
    ReportedContentType.outing: _outing,
    ReportedContentType.post: _post,
}

_MODERATED = {
    ReportedContentType.chat_message,
    ReportedContentType.direct_message,
    ReportedContentType.post,
}

_TABLES: dict[ReportedContentType, Any] = {
    ReportedContentType.chat_message: ChatMessageRow,
    ReportedContentType.direct_message: DirectMessageRow,
    ReportedContentType.outing: OutingRow,
    ReportedContentType.post: PostRow,
}


def hide_content(content_type: ReportedContentType, content_id: uuid.UUID) -> Update:
    """Statement that hides a content by moderation (TG-740).

    Only a visible content is touched, so a second reviewed report of the same
    content keeps the moment it was first hidden. A content deleted meanwhile
    matches no row.
    """
    table = _TABLES[content_type]
    return (
        update(table)
        .where(col(table.id) == content_id, col(table.hidden_at).is_(None))
        .values(hidden_at=func.now())
    )


class SqlReportableContent:
    """Finds a reportable content in the tables of the features that own it.

    One primary-key lookup per call. The adapter returns the whole text; cutting
    the excerpt is the report's job.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def find(
        self,
        content_type: ReportedContentType,
        content_id: uuid.UUID,
        reporter_id: uuid.UUID,
    ) -> ReportedContent | None:
        # A content already hidden (TG-740) is not reported again, and one not
        # approved yet is seen by no one else (TG-81).
        table = _TABLES[content_type]
        statement = _LOOKUPS[content_type](content_id, reporter_id).where(
            col(table.hidden_at).is_(None)
        )
        if content_type in _MODERATED:
            statement = statement.where(
                col(table.moderation_status) == ModerationStatus.APPROVED
            )
        with database_errors():
            async with self._session_factory() as session:
                record = (await session.execute(statement)).one_or_none()
        if record is None:
            return None
        author_id, *texts = tuple(record)
        image_path = None
        if content_type is ReportedContentType.post:
            *texts, image_path = texts
        # An outing has a title and maybe a description (empty if it has none).
        return ReportedContent(
            author_id=author_id,
            excerpt="\n\n".join(text for text in texts if text),
            image_path=image_path,
        )
