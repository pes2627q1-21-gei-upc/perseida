"""The content tables seen from the moderation worker (TG-81, task 4/8)."""

from pydantic import AwareDatetime
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind, ModerationTarget, QueueItem
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.infrastructure.chat.tables import ChatMessageRow
from app.infrastructure.direct_chat.tables import DirectMessageRow
from app.infrastructure.posts.repository import (
    _revision_status,
    _revision_text,
    _to_domain,
)
from app.infrastructure.posts.tables import PostRow

type MessageTable = type[ChatMessageRow] | type[DirectMessageRow]

_MESSAGE_TABLES: dict[ContentKind, MessageTable] = {
    ContentKind.CHAT_MESSAGE: ChatMessageRow,
    ContentKind.DIRECT_MESSAGE: DirectMessageRow,
}
# Messages are never edited: they are queued with version 1 (task 3/8).
_MESSAGE_VERSION = 1
_PENDING = ModerationStatus.PENDING.value


class SqlModeratedContent:
    """Implements ``ModeratedContent`` over posts, chat and direct messages.

    A hidden content (TG-740) is moderated as any other: both states are
    independent.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        if item.kind is ContentKind.POST:
            return await self._load_post(item)
        return await self._load_message(_MESSAGE_TABLES[item.kind], item)

    async def apply(
        self, item: QueueItem, verdict: Verdict, *, now: AwareDatetime
    ) -> None:
        if item.kind is ContentKind.POST:
            await self._apply_post(item, verdict, now)
        else:
            await self._apply_message(_MESSAGE_TABLES[item.kind], item, verdict)

    async def _load_post(self, item: QueueItem) -> ModerationTarget | None:
        async with self._session_factory() as session:
            row = await session.get(PostRow, item.content_id)
        if row is None or row.version != item.version:
            return None
        post = _to_domain(row, author_name=None)
        if not post.awaiting_verdict:
            return None
        if post.pending_revision is not None:
            # An edit changes only the text: the image was moderated with the post.
            return ModerationTarget(text=post.pending_revision.text)
        return ModerationTarget(text=post.text, image_path=post.image_path)

    async def _apply_post(
        self, item: QueueItem, verdict: Verdict, now: AwareDatetime
    ) -> None:
        async with self._session_factory() as session, session.begin():
            # Read again under lock: an edit made after ``load`` is never undone.
            row = (
                await session.execute(
                    select(PostRow)
                    .where(col(PostRow.id) == item.content_id)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if row is None:
                return
            post = _to_domain(row, author_name=None).apply_verdict(
                item.version, verdict, now=now
            )
            # The version condition repeats what the lock already guarantees
            # (decision of the review of task 3/8).
            await session.execute(
                update(PostRow)
                .where(
                    col(PostRow.id) == item.content_id,
                    col(PostRow.version) == item.version,
                )
                .values(
                    moderation_status=post.moderation_status.value,
                    text=post.text,
                    edited_at=post.edited_at,
                    pending_revision_text=_revision_text(post),
                    pending_revision_status=_revision_status(post),
                )
                .execution_options(synchronize_session=False)
            )

    async def _load_message(
        self, table: MessageTable, item: QueueItem
    ) -> ModerationTarget | None:
        if item.version != _MESSAGE_VERSION:
            return None
        statement = select(col(table.text)).where(
            col(table.id) == item.content_id,
            col(table.moderation_status) == _PENDING,
        )
        async with self._session_factory() as session:
            text = await session.scalar(statement)
        return None if text is None else ModerationTarget(text=text)

    async def _apply_message(
        self, table: MessageTable, item: QueueItem, verdict: Verdict
    ) -> None:
        status = ModerationStatus.PENDING.after(verdict).value
        async with self._session_factory() as session, session.begin():
            await session.execute(
                update(table)
                .where(
                    col(table.id) == item.content_id,
                    col(table.moderation_status) == _PENDING,
                )
                .values(moderation_status=status)
            )
