import uuid

from sqlalchemy import delete, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col, select

from app.domain.posts.votes import PhotoTally, PhotoVote
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.posts.tables import PhotoVoteRow, PostRow


class SqlPhotoVoteRepository:
    """PostgreSQL storage of the votes for the best photo of each event (TG-67)."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def cast(self, vote: PhotoVote) -> None:
        # One row per (event, user): a new vote replaces the old one in the same
        # statement, so two votes at once leave one, never two.
        statement = insert(PhotoVoteRow).values(
            event_id=vote.event_id,
            user_id=vote.user_id,
            post_id=vote.post_id,
            voted_at=vote.voted_at,
        )
        statement = statement.on_conflict_do_update(
            index_elements=["event_id", "user_id"],
            set_={
                "post_id": statement.excluded.post_id,
                "voted_at": statement.excluded.voted_at,
            },
        )
        async with self._session_factory() as session, session.begin():
            await session.execute(statement)

    async def withdraw(self, event_id: uuid.UUID, user_id: uuid.UUID) -> None:
        statement = delete(PhotoVoteRow).where(
            col(PhotoVoteRow.event_id) == event_id,
            col(PhotoVoteRow.user_id) == user_id,
        )
        async with self._session_factory() as session, session.begin():
            await session.execute(statement)

    async def tallies(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> list[PhotoTally]:
        # Only visible posts with a photo count (a hidden one keeps its rows, in
        # case moderation shows it again).
        statement = (
            select(
                col(PhotoVoteRow.post_id),
                col(PostRow.created_at),
                func.count(),
                func.bool_or(col(PhotoVoteRow.user_id) == viewer_id),
            )
            .join(PostRow, col(PostRow.id) == col(PhotoVoteRow.post_id))
            .where(
                col(PhotoVoteRow.event_id) == event_id,
                col(PostRow.hidden_at).is_(None),
                # Only approved posts are seen by everybody (TG-81).
                col(PostRow.moderation_status) == ModerationStatus.APPROVED,
                col(PostRow.image_path).is_not(None),
            )
            .group_by(col(PhotoVoteRow.post_id), col(PostRow.created_at))
        )
        async with self._session_factory() as session:
            rows = (await session.execute(statement)).all()
        return [
            PhotoTally(
                post_id=post_id,
                created_at=created_at,
                votes=votes,
                voted_by_me=bool(mine),
            )
            for post_id, created_at, votes, mine in rows
        ]
