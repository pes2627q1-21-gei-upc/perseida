import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Uuid, delete, exists, func, literal, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased
from sqlmodel import col, or_, tuple_

from app.domain.follows.errors import USER_NOT_FOUND
from app.domain.follows.models import (
    Follow,
    FollowCounts,
    FollowCursor,
    FollowListItem,
    FollowOutcome,
    FollowPage,
)
from app.domain.shared.errors import NotFoundError
from app.domain.users.models import AccountStatus
from app.infrastructure.direct_chat.tables import UserBlockRow
from app.infrastructure.follows.tables import FollowRow
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.persistence.locks import lock_pair
from app.infrastructure.users.tables import UserRow

FOREIGN_KEY_VIOLATION = "23503"


def _is_visible() -> tuple[Any, Any]:
    """Conditions of an account that counts: not deleted, not suspended or banned."""
    return (
        col(UserRow.deleted_at).is_(None),
        col(UserRow.status) == AccountStatus.ACTIVE.value,
    )


def _blocked_between(a: uuid.UUID, b: uuid.UUID) -> Any:
    return exists().where(
        or_(
            (col(UserBlockRow.blocker_id) == a) & (col(UserBlockRow.blocked_id) == b),
            (col(UserBlockRow.blocker_id) == b) & (col(UserBlockRow.blocked_id) == a),
        )
    )


def _followers_count(user_id: uuid.UUID) -> Any:
    return (
        select(func.count())
        .select_from(FollowRow)
        .join(UserRow, col(UserRow.id) == col(FollowRow.follower_id))
        .where(col(FollowRow.followed_id) == user_id, *_is_visible())
    )


def _following_count(user_id: uuid.UUID) -> Any:
    return (
        select(func.count())
        .select_from(FollowRow)
        .join(UserRow, col(UserRow.id) == col(FollowRow.followed_id))
        .where(col(FollowRow.follower_id) == user_id, *_is_visible())
    )


def _follows_visible(follower_id: uuid.UUID, followed_id: uuid.UUID) -> Any:
    """EXISTS: the follower follows ``followed_id`` and that account counts."""
    return (
        select(col(FollowRow.id))
        .join(UserRow, col(UserRow.id) == col(FollowRow.followed_id))
        .where(
            col(FollowRow.follower_id) == follower_id,
            col(FollowRow.followed_id) == followed_id,
            *_is_visible(),
        )
        .exists()
    )


class SqlFollowRepository:
    """``FollowRepository`` on PostgreSQL; each call is its own transaction.

    The filters, order and keyset paging run in the query: each list walks its
    composite index ``(owner, created_at DESC, id DESC)``, and the pair lookups use
    the UNIQUE on ``(follower_id, followed_id)``.

    The service checks that the account can be followed (``ensure_followable``)
    before ``follow``; an account that changes state between that check and the
    INSERT is not guarded, and the follow is stored anyway: the counters and lists
    filter by the state of the other side at read time.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def follow(self, follow: Follow) -> FollowOutcome:
        pair = (follow.follower_id, follow.followed_id)
        # One SELECT decides: a block in either direction inserts nothing.
        row = select(
            literal(follow.id, Uuid()),
            literal(follow.follower_id, Uuid()),
            literal(follow.followed_id, Uuid()),
            literal(follow.created_at, DateTime(timezone=True)),
        ).where(~_blocked_between(*pair))
        statement = (
            insert(FollowRow)
            .from_select(["id", "follower_id", "followed_id", "created_at"], row)
            .on_conflict_do_nothing(index_elements=["follower_id", "followed_id"])
            .returning(col(FollowRow.id))
        )
        with database_errors():
            async with self._session_factory() as session:
                # Same lock as block/unblock: a follow and a block of the pair
                # never interleave.
                await lock_pair(session, *pair)
                try:
                    created = await session.scalar(statement)
                except IntegrityError as exc:
                    # Either user is gone (deleted between the check and the insert,
                    # or never there): the foreign key fails; anything else is a bug.
                    if getattr(exc.orig, "sqlstate", None) != FOREIGN_KEY_VIOLATION:
                        raise
                    raise NotFoundError(
                        USER_NOT_FOUND, "The user does not exist"
                    ) from exc
                blocked = created is None and bool(
                    await session.scalar(select(_blocked_between(*pair)))
                )
                await session.commit()
        if created is not None:
            return FollowOutcome.CREATED
        return FollowOutcome.BLOCKED if blocked else FollowOutcome.EXISTING

    async def unfollow(self, follower_id: uuid.UUID, followed_id: uuid.UUID) -> None:
        statement = delete(FollowRow).where(
            col(FollowRow.follower_id) == follower_id,
            col(FollowRow.followed_id) == followed_id,
        )
        with database_errors():
            async with self._session_factory() as session:
                await session.execute(statement)
                await session.commit()

    async def counts(self, user_id: uuid.UUID) -> FollowCounts:
        with database_errors():
            async with self._session_factory() as session:
                row = (
                    await session.execute(
                        select(
                            _followers_count(user_id).scalar_subquery(),
                            _following_count(user_id).scalar_subquery(),
                        )
                    )
                ).one()
        return FollowCounts(followers=row[0], following=row[1])

    async def profile_stats(
        self, user_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> tuple[FollowCounts, bool]:
        # One SELECT with scalar subqueries: counters and relation, one round trip.
        statement = select(
            _followers_count(user_id).scalar_subquery(),
            _following_count(user_id).scalar_subquery(),
            _follows_visible(viewer_id, user_id),
        )
        with database_errors():
            async with self._session_factory() as session:
                row = (await session.execute(statement)).one()
        return FollowCounts(followers=row[0], following=row[1]), bool(row[2])

    async def following_ids(
        self, user_id: uuid.UUID, limit: int | None = None
    ) -> list[uuid.UUID]:
        statement = (
            select(col(FollowRow.followed_id))
            .join(UserRow, col(UserRow.id) == col(FollowRow.followed_id))
            .where(col(FollowRow.follower_id) == user_id, *_is_visible())
            .order_by(col(FollowRow.created_at).desc(), col(FollowRow.id).desc())
        )
        if limit is not None:
            statement = statement.limit(limit)
        with database_errors():
            async with self._session_factory() as session:
                return list((await session.scalars(statement)).all())

    async def is_following(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> bool:
        statement = select(_follows_visible(follower_id, followed_id))
        with database_errors():
            async with self._session_factory() as session:
                return bool(await session.scalar(statement))

    async def list_followers(
        self,
        user_id: uuid.UUID,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        return await self._page(
            col(FollowRow.followed_id) == user_id,
            col(FollowRow.follower_id),
            viewer_id,
            cursor,
            limit,
        )

    async def list_following(
        self,
        user_id: uuid.UUID,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        return await self._page(
            col(FollowRow.follower_id) == user_id,
            col(FollowRow.followed_id),
            viewer_id,
            cursor,
            limit,
        )

    async def _page(
        self,
        owner_side: Any,
        other_side: Any,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        if limit < 1:
            raise ValueError("limit must be at least 1")
        viewer_follow = aliased(FollowRow)
        viewer_follows_user = exists().where(
            col(viewer_follow.follower_id) == viewer_id,
            col(viewer_follow.followed_id) == col(UserRow.id),
        )
        statement = (
            select(
                col(UserRow.id),
                col(UserRow.display_name),
                col(UserRow.avatar_url),
                col(FollowRow.created_at),
                col(FollowRow.id),
                viewer_follows_user,
            )
            .join(UserRow, col(UserRow.id) == other_side)
            .where(owner_side, *_is_visible())
            .order_by(col(FollowRow.created_at).desc(), col(FollowRow.id).desc())
            .limit(limit + 1)
        )
        if cursor is not None:
            statement = statement.where(
                tuple_(col(FollowRow.created_at), col(FollowRow.id))
                < tuple_(cursor.at, cursor.id)
            )
        with database_errors():
            async with self._session_factory() as session:
                found = (await session.execute(statement)).all()
        page = found[:limit]
        items = [
            FollowListItem(
                user_id=user_id,
                display_name=name,
                avatar_url=avatar,
                followed_at=at,
                is_following=bool(following),
            )
            for user_id, name, avatar, at, _, following in page
        ]
        next_cursor = None
        if len(found) > limit:
            last_at: datetime = page[-1][3]
            next_cursor = FollowCursor(at=last_at, id=page[-1][4])
        return FollowPage(items=items, next_cursor=next_cursor)
