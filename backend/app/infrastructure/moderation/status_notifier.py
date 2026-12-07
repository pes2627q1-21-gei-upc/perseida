"""Tells the author the verdict of her content (TG-81, task 6/8)."""

import json
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind, QueueItem
from app.domain.realtime.models import Frame, FrameType, direct_user_channel
from app.domain.shared.moderation import ModerationStatus
from app.domain.shared.ports import PubSub
from app.infrastructure.chat.tables import ChatMessageRow
from app.infrastructure.direct_chat.tables import DirectMessageRow
from app.infrastructure.posts.mapping import to_domain
from app.infrastructure.posts.tables import PostRow


class PubSubModerationStatusNotifier:
    """``ModerationStatusNotifier`` over the internal channel of the author.

    It tells the effective status (that of the pending revision of a post, if it
    has one) and nothing when the content is gone, waits again for a verdict or
    the verdict was of an older version of a post.
    """

    def __init__(
        self, session_factory: async_sessionmaker[AsyncSession], pubsub: PubSub
    ) -> None:
        self._session_factory = session_factory
        self._pubsub = pubsub

    async def resolved(self, item: QueueItem) -> None:
        found = await self._author_and_status(item)
        if found is None:
            return
        author_id, status = found
        if status is ModerationStatus.PENDING:
            return
        frame = Frame(
            type=FrameType.MODERATION_STATUS,
            payload={
                "content_type": item.kind.value,
                "content_id": str(item.content_id),
                "moderation_status": status.value,
            },
        )
        envelope = {
            "from": None,
            "frame": frame.model_dump(mode="json", exclude_none=True),
        }
        await self._pubsub.publish(direct_user_channel(author_id), json.dumps(envelope))

    async def _author_and_status(
        self, item: QueueItem
    ) -> tuple[uuid.UUID, ModerationStatus] | None:
        async with self._session_factory() as session:
            if item.kind is ContentKind.POST:
                row = await session.get(PostRow, item.content_id)
                # Same version criterion as ``SqlModeratedContent.load``.
                if row is None or row.version != item.version:
                    return None
                post = to_domain(row, author_name=None)
                revision = post.pending_revision
                status = revision.status if revision else post.moderation_status
                return post.author.id, status
            if item.kind is ContentKind.CHAT_MESSAGE:
                statement = select(
                    col(ChatMessageRow.author_id), col(ChatMessageRow.moderation_status)
                ).where(col(ChatMessageRow.id) == item.content_id)
            else:
                statement = select(
                    col(DirectMessageRow.sender_id),
                    col(DirectMessageRow.moderation_status),
                ).where(col(DirectMessageRow.id) == item.content_id)
            found = (await session.execute(statement)).one_or_none()
        if found is None:
            return None
        return found[0], ModerationStatus(found[1])
