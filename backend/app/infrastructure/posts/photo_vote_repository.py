import uuid
from collections.abc import Collection
from typing import Any

from sqlalchemy import delete, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col, select

from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.votes import PhotoTally, PhotoVote
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.persistence.errors import database_session
from app.infrastructure.posts.tables import PhotoVoteRow, PostRow

FOREIGN_KEY_VIOLATION = "23503"


class SqlPhotoVoteRepository:
    """PostgreSQL storage of the votes for the best photo of each event (TG-67).

    A connection failure reaches the service as ``ExternalServiceError`` (503), as
    ADR-0018 asks of the repositories (review of PR #286).
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def cast(self, vote: PhotoVote) -> bool:
        # One row per (event, user): a new vote replaces the old one in the same
        # statement, so two votes at once leave one, never two.
        statement = insert(PhotoVoteRow).values(
            event_id=vote.event_id,
            user_id=vote.user_id,
            post_id=vote.post_id,
            voted_at=vote.voted_at,
        )
        upsert = statement.on_conflict_do_update(
            index_elements=["event_id", "user_id"],
            set_={
                "post_id": statement.excluded.post_id,
                "voted_at": statement.excluded.voted_at,
            },
            # The same vote again changes nothing and returns no row.
            where=col(PhotoVoteRow.post_id) != statement.excluded.post_id,
        ).returning(col(PhotoVoteRow.user_id))
        try:
            async with (
                database_session(self._session_factory) as session,
                session.begin(),
            ):
                changed = (await session.execute(upsert)).first()
        except IntegrityError as exc:
            # The post (or its event) was deleted between the read and the insert:
            # the foreign key fails, and the photo is not there (review of PR #286).
            if getattr(exc.orig, "sqlstate", None) != FOREIGN_KEY_VIOLATION:
                raise
            raise NotFoundError(
                POST_NOT_FOUND, f"Post {vote.post_id} does not exist"
            ) from exc
        return changed is not None

    async def withdraw(self, event_id: uuid.UUID, user_id: uuid.UUID) -> None:
        statement = delete(PhotoVoteRow).where(
            col(PhotoVoteRow.event_id) == event_id,
            col(PhotoVoteRow.user_id) == user_id,
        )
        async with database_session(self._session_factory) as session, session.begin():
            await session.execute(statement)

    async def tallies(
        self,
        event_id: uuid.UUID,
        viewer_id: uuid.UUID,
        post_ids: Collection[uuid.UUID],
    ) -> list[PhotoTally]:
        # Only the posts asked for (a page, or one post) are counted.
        statement = self._tallies(event_id, viewer_id).where(
            col(PhotoVoteRow.post_id).in_(list(post_ids))
        )
        return [_tally(row) for row in await self._rows(statement)]

    async def best(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> PhotoTally | None:
        # Chosen in the query: the most votes, then the oldest, then the lowest id.
        statement = (
            self._tallies(event_id, viewer_id)
            .order_by(
                func.count().desc(),
                col(PostRow.created_at),
                col(PhotoVoteRow.post_id),
            )
            .limit(1)
        )
        rows = await self._rows(statement)
        return _tally(rows[0]) if rows else None

    @staticmethod
    def _tallies(event_id: uuid.UUID, viewer_id: uuid.UUID) -> Any:
        # Only visible posts with a photo count (a hidden one keeps its rows, in
        # case moderation shows it again).
        return (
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

    async def _rows(self, statement: Any) -> list[Any]:
        async with database_session(self._session_factory) as session:
            return list((await session.execute(statement)).all())


def _tally(row: Any) -> PhotoTally:
    post_id, created_at, votes, mine = row
    return PhotoTally(
        post_id=post_id, created_at=created_at, votes=votes, voted_by_me=bool(mine)
    )
