"""The verdict of a chat or direct message, shared by the two modules (TG-81, 4/8).

Both tables have the same columns the worker needs (``id``, ``text`` and
``moderation_status``) and one that holds the author, with a name of its own. Each
module builds its own adapter with its table and its author column
(``chat/moderated_content.py``, ``direct_chat/moderated_content.py``), so neither
imports the other.
"""

import uuid
from typing import Any

from pydantic import AwareDatetime
from sqlalchemy import Select, String, false, literal, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import (
    ContentOutcome,
    ModeratedRef,
    ModerationTarget,
    QueueItem,
)
from app.domain.shared.errors import ConflictError
from app.domain.shared.moderation import (
    MODERATION_REVIEW_CONFLICT,
    ModerationStatus,
    ReviewDecision,
    Verdict,
)
from app.infrastructure.persistence.moderation_review import open_review_statement

# Messages are never edited: they are queued with version 1 (task 3/8).
_MESSAGE_VERSION = 1
_PENDING = ModerationStatus.PENDING


# The mapped class of a message table; both have ``id``, ``text`` and
# ``moderation_status`` (SQLModel classes do not share a base that says so).
type MessageTable = Any


class SqlModeratedMessages:
    """Implements ``ModeratedContent`` over the messages of one table.

    A hidden message (TG-740) is moderated as any other: both states are
    independent.
    """

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        table: MessageTable,
        author: Any,
    ) -> None:
        """``author`` is the column of ``table`` that holds who wrote the message."""
        self._session_factory = session_factory
        self._table = table
        self._author = author

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        if item.version != _MESSAGE_VERSION:
            return None
        statement = select(col(self._table.text)).where(
            col(self._table.id) == item.content_id,
            col(self._table.moderation_status) == _PENDING.value,
        )
        async with self._session_factory() as session:
            text = await session.scalar(statement)
        return None if text is None else ModerationTarget(text=text)

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: AwareDatetime,
        category: str | None = None,
    ) -> None:
        status = _PENDING.after(verdict)
        content_id: uuid.UUID = item.content_id
        async with self._session_factory() as session, session.begin():
            resolved = await session.scalar(
                update(self._table)
                .where(
                    col(self._table.id) == content_id,
                    col(self._table.moderation_status) == _PENDING.value,
                )
                .values(moderation_status=status.value)
                .returning(col(self._table.id))
            )
            if resolved is not None and status is ModerationStatus.IN_REVIEW:
                await session.execute(open_review_statement(item, now, category))

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        statement = select(col(self._author), col(self._table.moderation_status)).where(
            col(self._table.id) == ref.content_id
        )
        async with self._session_factory() as session:
            found = (await session.execute(statement)).one_or_none()
        if found is None:
            return None
        return ContentOutcome(author_id=found[0], status=ModerationStatus(found[1]))


class SqlReviewedMessages:
    """Implements ``ReviewableContent`` over the messages of one table (TG-812)."""

    def __init__(self, table: MessageTable, author: Any) -> None:
        self._table = table
        self._author = author

    def in_review(self) -> Select[*tuple[Any, ...]]:
        return select(
            col(self._table.id).label("content_id"),
            literal(_MESSAGE_VERSION).label("version"),
            col(self._table.text).label("content_text"),
            col(self._author).label("author_id"),
            false().label("is_edit"),
            literal(None).cast(String).label("image_path"),
        ).where(col(self._table.moderation_status) == ModerationStatus.IN_REVIEW.value)

    async def decide(
        self,
        session: AsyncSession,
        content_id: uuid.UUID,
        version: int,
        decision: ReviewDecision,
        *,
        now: AwareDatetime,
    ) -> ModerationStatus:
        current = await session.scalar(
            select(col(self._table.moderation_status))
            .where(col(self._table.id) == content_id)
            .with_for_update()
        )
        if current is None or version != _MESSAGE_VERSION:
            raise ConflictError(
                MODERATION_REVIEW_CONFLICT, "The reviewed message does not exist"
            )
        status = ModerationStatus(current).reviewed(decision)
        await session.execute(
            update(self._table)
            .where(col(self._table.id) == content_id)
            .values(moderation_status=status.value)
        )
        return status
