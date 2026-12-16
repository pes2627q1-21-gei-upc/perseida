import logging
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime

from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.error_codes import USER_NOT_FOUND
from app.application.shared.errors import ExternalServiceError
from app.application.users.errors import INVALID_USER_CURSOR
from app.domain.auth.ports import SessionStore
from app.domain.shared.errors import ConflictError, NotFoundError
from app.domain.users.models import AccountStatus, Role, User
from app.domain.users.ports import (
    UserAdminRepository,
    UserCursor,
    UserListQuery,
    UserRepository,
)

logger = logging.getLogger(__name__)

DEFAULT_PAGE_SIZE = 25


def _utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True, slots=True)
class UserAdminPage:
    """A page of accounts and the opaque cursor of the next one."""

    items: list[User]
    next_cursor: str | None = None
    suspended_by_names: Mapping[uuid.UUID, str | None] = field(default_factory=dict)


class UserAdminService:
    def __init__(
        self,
        users: UserRepository,
        admin_users: UserAdminRepository,
        sessions: SessionStore,
        now: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._users = users
        self._admin_users = admin_users
        self._sessions = sessions
        self._now = now

    async def list_users(
        self,
        *,
        q: str | None = None,
        status: AccountStatus | None = None,
        role: Role | None = None,
        limit: int = DEFAULT_PAGE_SIZE,
        cursor: str | None = None,
    ) -> UserAdminPage:
        """Return a page of accounts matching the filters.

        Raises:
            ValidationError: INVALID_USER_CURSOR if ``cursor`` is malformed.
        """
        position = None
        if cursor is not None:
            created_at, id_ = decode_cursor(cursor, INVALID_USER_CURSOR)
            position = UserCursor(created_at, id_)
        page = await self._admin_users.list_users(
            UserListQuery(q=q, status=status, role=role, limit=limit, cursor=position)
        )
        next_cursor = (
            encode_cursor(page.next_cursor.created_at, page.next_cursor.id)
            if page.next_cursor is not None
            else None
        )
        return UserAdminPage(
            items=page.items,
            next_cursor=next_cursor,
            suspended_by_names=page.suspended_by_names,
        )

    async def suspend(self, admin: User, user_id: uuid.UUID, reason: str) -> User:
        """Suspend an account and close its sessions.

        The suspension is saved first, only if the stored status is still the one
        that was read. If the session store is down the account stays suspended
        and every protected request rejects it (403 ACCOUNT_SUSPENDED), because
        the status is read from the database on each request; the refresh token
        lives on until it expires but grants no access.

        If the status changed in the meantime the account is reloaded and the
        domain rule is applied again to the fresh state: the right conflict
        propagates, or, if it still passes, the save is retried once.

        Raises:
            NotFoundError: USER_NOT_FOUND if the account does not exist or is
                deleted.
            ConflictError: ACCOUNT_NOT_SUSPENDABLE, ACCOUNT_ALREADY_SUSPENDED,
                CANNOT_SUSPEND_SELF or CANNOT_SUSPEND_ADMIN.
            ValidationError: the reason is empty or too long.
        """
        target = await self._get_existing(user_id)
        at = self._now()
        suspended = target.suspend(reason, admin.id, at)
        if not await self._admin_users.save_suspension(suspended, target.status):
            target = await self._get_existing(user_id)
            suspended = target.suspend(reason, admin.id, at)
            if not await self._admin_users.save_suspension(suspended, target.status):
                raise ConflictError(
                    "ACCOUNT_NOT_SUSPENDABLE", "The account could not be suspended"
                )
        try:
            await self._sessions.revoke_all(target.google_sub)
        except ExternalServiceError:
            logger.warning("Could not revoke the sessions of a suspended account")
        self._audit("user suspended", admin, target, at)
        return suspended

    async def reactivate(self, user_id: uuid.UUID, admin: User) -> User:
        """Lift the suspension of an account; idempotent on an active one.

        The save is conditional on the account still being suspended; if it was
        changed meanwhile the account is reloaded and the rule re-applied (one
        retry at most).

        Raises:
            NotFoundError: USER_NOT_FOUND if the account does not exist or is
                deleted.
            ConflictError: ACCOUNT_NOT_SUSPENDABLE if it is banned, or if the
                reactivation could not be saved.
        """
        target = await self._get_existing(user_id)
        for _attempt in range(2):
            reactivated = target.reactivate()
            if target.status is AccountStatus.ACTIVE:
                return target
            if await self._admin_users.save_suspension(
                reactivated, AccountStatus.SUSPENDED
            ):
                self._audit("user reactivated", admin, target, self._now())
                return reactivated
            target = await self._get_existing(user_id)
        raise ConflictError(
            "ACCOUNT_NOT_SUSPENDABLE", "The account could not be reactivated"
        )

    async def _get_existing(self, user_id: uuid.UUID) -> User:
        user = await self._users.get_by_id(user_id)
        if user is None or user.is_deleted:
            raise NotFoundError(USER_NOT_FOUND, "User not found")
        return user

    def _audit(self, action: str, admin: User, target: User, at: datetime) -> None:
        # Ids and time only: never the email, the reason or the Google sub.
        logger.info(
            action,
            extra={
                "action": action,
                "actor_id": str(admin.id),
                "target_id": str(target.id),
                "at": at.isoformat(),
            },
        )
