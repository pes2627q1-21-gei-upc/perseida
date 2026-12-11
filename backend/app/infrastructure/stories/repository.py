import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Select, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind
from app.domain.shared.moderation import ModerationStatus
from app.domain.stories.models import EventStory, StoryAuthor
from app.infrastructure.persistence.moderation_queue import enqueue_statement
from app.infrastructure.stories.tables import StoryRow
from app.infrastructure.users.tables import UserRow


def to_domain(row: StoryRow, author_name: str | None) -> EventStory:
    return EventStory(
        id=row.id,
        event_id=row.event_id,
        author=StoryAuthor(id=row.user_id, name=author_name),
        image_path=row.image_path,
        created_at=row.created_at,
        expires_at=row.expires_at,
        status=ModerationStatus(row.status),
    )


def _with_author() -> Select[StoryRow, str | None]:
    # The author's profile name only: the email is personal data (TG-628).
    return select(StoryRow, col(UserRow.display_name)).join(
        UserRow, col(StoryRow.user_id) == col(UserRow.id)
    )


class SqlStoryRepository:
    """PostgreSQL storage of the 24-hour event stories, author joined in one query."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def create(self, story: EventStory) -> EventStory:
        row = StoryRow(
            id=story.id,
            event_id=story.event_id,
            user_id=story.author.id,
            image_path=story.image_path,
            created_at=story.created_at,
            expires_at=story.expires_at,
            status=story.status.value,
        )
        async with self._session_factory() as session, session.begin():
            session.add(row)
            # Queued in the same transaction (TG-81): a saved story always waits
            # for its verdict. Stories are never edited, so it is version 1.
            await session.execute(enqueue_statement(ContentKind.STORY, story.id, 1))
        return story

    async def get_by_id(self, story_id: uuid.UUID) -> EventStory | None:
        stmt = _with_author().where(col(StoryRow.id) == story_id)
        async with self._session_factory() as session:
            record = (await session.execute(stmt)).first()
        if record is None:
            return None
        row, display_name = record
        return to_domain(row, display_name)

    async def list_visible(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID, now: datetime
    ) -> list[EventStory]:
        stmt = (
            _with_author()
            .where(
                col(StoryRow.event_id) == event_id,
                # Expired at its exact instant (EventStory.is_expired uses >=).
                col(StoryRow.expires_at) > now,
                or_(
                    col(StoryRow.status) == ModerationStatus.APPROVED.value,
                    col(StoryRow.user_id) == viewer_id,
                ),
            )
            .order_by(col(StoryRow.created_at).desc(), col(StoryRow.id).desc())
        )
        return await self._fetch(stmt)

    async def delete(self, story_id: uuid.UUID) -> None:
        async with self._session_factory() as session, session.begin():
            await session.execute(delete(StoryRow).where(col(StoryRow.id) == story_id))

    async def list_expired(
        self, now: datetime, limit: int, after: uuid.UUID | None = None
    ) -> list[EventStory]:
        # Keyset pagination by id (uuidv7): a story the purge cannot remove does
        # not come back in the next batch, and ix_event_stories_expires_at serves
        # the filter.
        stmt = _with_author().where(col(StoryRow.expires_at) <= now)
        if after is not None:
            stmt = stmt.where(col(StoryRow.id) > after)
        return await self._fetch(stmt.order_by(col(StoryRow.id)).limit(limit))

    async def existing_image_paths(self, paths: Sequence[str]) -> set[str]:
        if not paths:
            return set()
        stmt = select(col(StoryRow.image_path)).where(
            col(StoryRow.image_path).in_(paths)
        )
        async with self._session_factory() as session:
            return set((await session.execute(stmt)).scalars().all())

    async def _fetch(self, stmt: Select[StoryRow, str | None]) -> list[EventStory]:
        async with self._session_factory() as session:
            records = (await session.execute(stmt)).all()
        return [to_domain(row, display_name) for row, display_name in records]
