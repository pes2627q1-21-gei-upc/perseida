import logging
import uuid
from dataclasses import dataclass

from app.application.follows.errors import INVALID_FOLLOW_CURSOR
from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.application.shared.errors import ForbiddenError, UnauthorizedError
from app.domain.follows.errors import FOLLOW_BLOCKED, USER_NOT_FOUND
from app.domain.follows.models import (
    Follow,
    FollowCursor,
    FollowListItem,
    FollowOutcome,
    FollowPage,
    ensure_followable,
)
from app.domain.follows.ports import FollowAccount, FollowAccounts, FollowRepository
from app.domain.shared.account import AccountStatus
from app.domain.shared.errors import BusinessRuleViolation, NotFoundError
from app.domain.shared.ports import ActivityLog

logger = logging.getLogger(__name__)

FOLLOWERS = "followers"
FOLLOWING = "following"


@dataclass(frozen=True, slots=True)
class FollowListPage:
    """A page of a followers/following list; ``next_cursor`` is opaque."""

    items: list[FollowListItem]
    next_cursor: str | None = None


@dataclass(frozen=True, slots=True)
class PublicFollowStats:
    """The follow numbers of a public profile, as the session user sees them."""

    followers_count: int
    following_count: int
    is_following: bool


class FollowService:
    """Follows between users (TG-62)."""

    def __init__(
        self,
        follows: FollowRepository,
        users: FollowAccounts,
        activity_log: ActivityLog,
    ) -> None:
        self._follows = follows
        self._users = users
        self._activity_log = activity_log

    async def follow(self, google_sub: str, user_id: uuid.UUID) -> None:
        """Make the session user follow ``user_id``. Idempotent.

        A new follow reports both totals to the activity log (best-effort).

        Raises:
            UnauthorizedError: INVALID_SESSION if the session points to no account.
            ForbiddenError: ACCOUNT_SUSPENDED or ACCOUNT_DELETED, about the caller.
            NotFoundError: USER_NOT_FOUND if the account does not exist or is deleted.
            BusinessRuleViolation: USER_NOT_FOLLOWABLE (suspended or banned),
                CANNOT_FOLLOW_SELF or FOLLOW_BLOCKED.
        """
        actor = await self._get_active(google_sub)
        target = await self._get_existing(user_id)
        ensure_followable(
            is_deleted=target.is_deleted,
            is_active=target.account_status is AccountStatus.ACTIVE,
        )
        outcome = await self._follows.follow(Follow.create(actor.id, user_id))
        if outcome is FollowOutcome.BLOCKED:
            raise BusinessRuleViolation(FOLLOW_BLOCKED, "The follow is blocked")
        if outcome is FollowOutcome.CREATED:
            await self._record_totals(actor.id, user_id)

    async def unfollow(self, google_sub: str, user_id: uuid.UUID) -> None:
        """Make the session user stop following ``user_id``. Idempotent.

        The target is not checked: any follow can be undone.

        Raises:
            UnauthorizedError: INVALID_SESSION if the session points to no account.
            ForbiddenError: ACCOUNT_SUSPENDED or ACCOUNT_DELETED, about the caller.
        """
        actor = await self._get_active(google_sub)
        await self._follows.unfollow(actor.id, user_id)

    async def following_ids(self, google_sub: str) -> list[uuid.UUID]:
        """Return the ids the session user follows, newest first."""
        actor = await self._get_active(google_sub)
        return await self._follows.following_ids(actor.id)

    async def followers(
        self, google_sub: str, user_id: uuid.UUID, limit: int, cursor: str | None
    ) -> FollowListPage:
        """Page the followers of ``user_id``, newest first.

        Raises:
            UnauthorizedError: INVALID_SESSION if the session points to no account.
            ForbiddenError: ACCOUNT_SUSPENDED or ACCOUNT_DELETED, about the caller.
            NotFoundError: USER_NOT_FOUND if the account does not exist or is deleted.
            ValidationError: INVALID_FOLLOW_CURSOR if ``cursor`` is malformed.
        """
        actor = await self._get_active(google_sub)
        decoded = _decode(cursor)
        await self._get_existing(user_id)
        page = await self._follows.list_followers(user_id, actor.id, decoded, limit)
        return _encode(page)

    async def following(
        self, google_sub: str, user_id: uuid.UUID, limit: int, cursor: str | None
    ) -> FollowListPage:
        """Page the users ``user_id`` follows, newest first.

        Raises:
            UnauthorizedError: INVALID_SESSION if the session points to no account.
            ForbiddenError: ACCOUNT_SUSPENDED or ACCOUNT_DELETED, about the caller.
            NotFoundError: USER_NOT_FOUND if the account does not exist or is deleted.
            ValidationError: INVALID_FOLLOW_CURSOR if ``cursor`` is malformed.
        """
        actor = await self._get_active(google_sub)
        decoded = _decode(cursor)
        await self._get_existing(user_id)
        page = await self._follows.list_following(user_id, actor.id, decoded, limit)
        return _encode(page)

    async def public_stats(
        self, google_sub: str, user_id: uuid.UUID
    ) -> PublicFollowStats:
        """Return the counters of ``user_id`` and whether the session follows it."""
        actor = await self._get_active(google_sub)
        counts = await self._follows.counts(user_id)
        following = await self._follows.is_following(actor.id, user_id)
        return PublicFollowStats(counts.followers, counts.following, following)

    async def _record_totals(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> None:
        # Each report is best-effort and independent: the follow already stands.
        try:
            counts = await self._follows.counts(follower_id)
            await self._activity_log.record(follower_id, FOLLOWING, counts.following)
        except Exception:
            logger.warning("Could not record the following activity", exc_info=True)
        try:
            counts = await self._follows.counts(followed_id)
            await self._activity_log.record(followed_id, FOLLOWERS, counts.followers)
        except Exception:
            logger.warning("Could not record the followers activity", exc_info=True)

    async def _get_existing(self, user_id: uuid.UUID) -> FollowAccount:
        user = await self._users.get_by_id(user_id)
        if user is None or user.is_deleted:
            raise NotFoundError(USER_NOT_FOUND, "The user does not exist")
        return user

    async def _get_active(self, google_sub: str) -> FollowAccount:
        user = await self._users.get_by_google_sub(google_sub)
        if user is None:
            raise UnauthorizedError(INVALID_SESSION)
        match user.account_status:
            case AccountStatus.ACTIVE:
                return user
            case AccountStatus.SUSPENDED | AccountStatus.BANNED:
                raise ForbiddenError(ACCOUNT_SUSPENDED)
            case AccountStatus.DELETED:
                raise ForbiddenError(ACCOUNT_DELETED)


def _decode(cursor: str | None) -> FollowCursor | None:
    if cursor is None:
        return None
    at, id_ = decode_cursor(cursor, INVALID_FOLLOW_CURSOR)
    return FollowCursor(at, id_)


def _encode(page: FollowPage) -> FollowListPage:
    next_cursor = page.next_cursor
    return FollowListPage(
        page.items,
        None if next_cursor is None else encode_cursor(next_cursor.at, next_cursor.id),
    )
