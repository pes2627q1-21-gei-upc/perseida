import uuid
from collections.abc import Callable, Iterable

from app.domain.follows.models import (
    Follow,
    FollowCounts,
    FollowCursor,
    FollowListItem,
    FollowOutcome,
    FollowPage,
)
from app.domain.shared.errors import NotFoundError
from app.domain.users.models import AccountStatus, User


class InMemoryFollowRepository:
    """In-memory FollowRepository (TG-62) with the contract of the SQL one.

    ``users`` are the stored accounts: only an active, not deleted account counts
    in the counters, the lists and ``following_ids`` (an unknown id counts as
    gone). ``blocks`` are ``(blocker_id, blocked_id)`` pairs; a block in either
    direction makes ``follow`` return BLOCKED, and ``block`` (the same effect as
    ``SqlUserBlockRepository.block``) also drops the follows of the pair.
    The follows are kept by ``(follower_id, followed_id)``, so a second ``follow``
    of the same pair keeps the first one.
    """

    def __init__(
        self,
        users: Iterable[User] = (),
        blocks: Iterable[tuple[uuid.UUID, uuid.UUID]] = (),
        follows: Iterable[Follow] = (),
    ) -> None:
        self.users: dict[uuid.UUID, User] = {user.id: user for user in users}
        self.blocks: set[tuple[uuid.UUID, uuid.UUID]] = set(blocks)
        self.follows: dict[tuple[uuid.UUID, uuid.UUID], Follow] = {
            (f.follower_id, f.followed_id): f for f in follows
        }

    def _visible(self, user_id: uuid.UUID) -> bool:
        user = self.users.get(user_id)
        return (
            user is not None
            and user.deleted_at is None
            and user.status is AccountStatus.ACTIVE
        )

    def block(self, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> None:
        self.blocks.add((blocker_id, blocked_id))
        self.follows.pop((blocker_id, blocked_id), None)
        self.follows.pop((blocked_id, blocker_id), None)

    def unblock(self, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> None:
        self.blocks.discard((blocker_id, blocked_id))

    async def follow(self, follow: Follow) -> FollowOutcome:
        pair = (follow.follower_id, follow.followed_id)
        if not all(user_id in self.users for user_id in pair):
            raise NotFoundError("USER_NOT_FOUND", "The user does not exist")

        if pair in self.blocks or pair[::-1] in self.blocks:
            return FollowOutcome.BLOCKED
        if pair in self.follows:
            return FollowOutcome.EXISTING
        self.follows[pair] = follow
        return FollowOutcome.CREATED

    async def unfollow(self, follower_id: uuid.UUID, followed_id: uuid.UUID) -> None:
        self.follows.pop((follower_id, followed_id), None)

    async def counts(self, user_id: uuid.UUID) -> FollowCounts:
        return self._counts(user_id)

    def _counts(self, user_id: uuid.UUID) -> FollowCounts:
        return FollowCounts(
            followers=sum(
                1
                for f in self.follows.values()
                if f.followed_id == user_id and self._visible(f.follower_id)
            ),
            following=sum(
                1
                for f in self.follows.values()
                if f.follower_id == user_id and self._visible(f.followed_id)
            ),
        )

    async def is_following(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> bool:
        return self._is_following(follower_id, followed_id)

    def _is_following(self, follower_id: uuid.UUID, followed_id: uuid.UUID) -> bool:
        return (follower_id, followed_id) in self.follows and self._visible(followed_id)

    async def profile_stats(
        self, user_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> tuple[FollowCounts, bool]:
        return self._counts(user_id), self._is_following(viewer_id, user_id)

    async def following_ids(
        self, user_id: uuid.UUID, limit: int | None = None
    ) -> list[uuid.UUID]:
        ids = [
            f.followed_id
            for f in self._newest_first(
                f
                for f in self.follows.values()
                if f.follower_id == user_id and self._visible(f.followed_id)
            )
        ]
        return ids if limit is None else ids[:limit]

    async def list_followers(
        self,
        user_id: uuid.UUID,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        rows = (
            f
            for f in self.follows.values()
            if f.followed_id == user_id and self._visible(f.follower_id)
        )
        return self._page(rows, lambda f: f.follower_id, viewer_id, cursor, limit)

    async def list_following(
        self,
        user_id: uuid.UUID,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        rows = (
            f
            for f in self.follows.values()
            if f.follower_id == user_id and self._visible(f.followed_id)
        )
        return self._page(rows, lambda f: f.followed_id, viewer_id, cursor, limit)

    @staticmethod
    def _newest_first(rows: Iterable[Follow]) -> list[Follow]:
        return sorted(rows, key=lambda f: (f.created_at, f.id), reverse=True)

    def _page(
        self,
        rows: Iterable[Follow],
        other: Callable[[Follow], uuid.UUID],
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        if limit < 1:
            raise ValueError("limit must be at least 1")

        ordered = self._newest_first(rows)
        if cursor is not None:
            ordered = [
                f for f in ordered if (f.created_at, f.id) < (cursor.at, cursor.id)
            ]
        window = ordered[: limit + 1]
        page = window[:limit]
        viewer_follows = {
            followed for (follower, followed) in self.follows if follower == viewer_id
        }
        items = []
        for f in page:
            user = self.users[other(f)]
            items.append(
                FollowListItem(
                    user_id=user.id,
                    display_name=user.display_name,
                    avatar_url=user.avatar_url,
                    followed_at=f.created_at,
                    is_following=user.id in viewer_follows,
                )
            )
        next_cursor = (
            FollowCursor(at=page[-1].created_at, id=page[-1].id)
            if len(window) > limit
            else None
        )
        return FollowPage(items=items, next_cursor=next_cursor)
