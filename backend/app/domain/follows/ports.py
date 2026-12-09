import uuid
from typing import Protocol

from app.domain.follows.models import (
    Follow,
    FollowCounts,
    FollowCursor,
    FollowOutcome,
    FollowPage,
)


class FollowRepository(Protocol):
    """Durable storage of the follows (PostgreSQL).

    Counters, lists and ``following_ids`` leave out deleted, suspended and banned
    accounts of the other side.
    """

    async def follow(self, follow: Follow) -> FollowOutcome:
        """Store the follow unless the pair already has one or a block.

        Returns CREATED, EXISTING (the first row is kept) or BLOCKED (either user
        blocks the other).

        Raises:
            NotFoundError: USER_NOT_FOUND if either user does not exist.
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def unfollow(self, follower_id: uuid.UUID, followed_id: uuid.UUID) -> None:
        """Remove the follow; nothing happens if there was none.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def counts(self, user_id: uuid.UUID) -> FollowCounts:
        """Count the followers and the followed users of ``user_id``.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def following_ids(self, user_id: uuid.UUID) -> list[uuid.UUID]:
        """Return the ids ``user_id`` follows, newest first.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def is_following(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> bool:
        """Tell whether ``follower_id`` follows ``followed_id``.

        A followed account that is deleted, suspended or banned does not count.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def list_followers(
        self,
        user_id: uuid.UUID,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        """Page the followers of ``user_id``, newest first.

        ``is_following`` tells whether ``viewer_id`` follows each item. ``limit``
        must be at least 1.

        Raises:
            ValueError: if ``limit`` is below 1.
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def list_following(
        self,
        user_id: uuid.UUID,
        viewer_id: uuid.UUID,
        cursor: FollowCursor | None,
        limit: int,
    ) -> FollowPage:
        """Page the users ``user_id`` follows, newest first.

        Same ``viewer_id`` and ``limit`` rules as ``list_followers``.

        Raises:
            ValueError: if ``limit`` is below 1.
            ExternalServiceError: if the database is unavailable.
        """
        ...
