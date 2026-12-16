"""The 24-hour stories as the moderation worker sees them (TG-68, task TG-839)."""

from collections.abc import Callable
from datetime import UTC, datetime

from pydantic import AwareDatetime
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import (
    ContentOutcome,
    ModeratedRef,
    ModerationTarget,
    QueueItem,
)
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.infrastructure.stories.repository import to_domain
from app.infrastructure.stories.tables import StoryRow


class SqlModeratedStories:
    """Implements ``ModeratedContent`` over ``event_stories``.

    A story has an image and no text, and is never edited (always version 1). A
    story deleted or expired before its evaluation ignores the verdict: the worker
    then completes the item without calling the service.
    """

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._session_factory = session_factory
        self._now = now

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        async with self._session_factory() as session:
            row = await session.get(StoryRow, item.content_id)
        if row is None:
            return None
        # The worker never needs the author's name.
        story = to_domain(row, author_name=None)
        if story.status is not ModerationStatus.PENDING or story.is_expired(
            self._now()
        ):
            return None
        return ModerationTarget(image_path=story.image_path)

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: AwareDatetime,
        category: str | None = None,
    ) -> None:
        async with self._session_factory() as session, session.begin():
            # Locked so that a deletion in between waits for the verdict.
            row = (
                await session.execute(
                    select(StoryRow)
                    .where(col(StoryRow.id) == item.content_id)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if row is None:
                return
            story = to_domain(row, author_name=None).apply_verdict(verdict, now=now)
            await session.execute(
                update(StoryRow)
                .where(col(StoryRow.id) == item.content_id)
                .values(status=story.status.value)
                .execution_options(synchronize_session=False)
            )

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        async with self._session_factory() as session:
            row = await session.get(StoryRow, ref.content_id)
        if row is None:
            return None
        return ContentOutcome(
            author_id=row.user_id, status=ModerationStatus(row.status)
        )
