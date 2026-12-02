import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from app.domain.users.models import AccountStatus, Role, User


@dataclass(frozen=True, slots=True)
class UserCursor:
    """Keyset position: the ``(created_at, id)`` of the last user of a page."""

    created_at: datetime
    id: uuid.UUID


@dataclass(frozen=True, slots=True)
class UserListQuery:
    """Filters and keyset page of the admin user list."""

    q: str | None = None
    status: AccountStatus | None = None
    role: Role | None = None
    limit: int = 20
    cursor: UserCursor | None = None


@dataclass(frozen=True, slots=True)
class UserPage:
    """A page of users and the cursor of the next one (None on the last)."""

    items: list[User]
    next_cursor: UserCursor | None = None
    # Admin id -> name, only for the items with a ``suspended_by`` (None: no name).
    suspended_by_names: Mapping[uuid.UUID, str | None] = field(default_factory=dict)


class UserRepository(Protocol):
    async def get_by_google_sub(self, google_sub: str) -> User | None:
        """Return the account linked to a Google ``sub``, deleted ones included."""
        ...

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        """Return the account with this id, deleted ones included."""
        ...

    async def add(self, user: User) -> User:
        """Persist a new account with its Google identity, safe against races.

        If another request registered the same ``google_sub`` first, return that
        account instead of creating a second one.

        Raises:
            ConflictError: code EMAIL_ALREADY_REGISTERED if the email belongs to an
                account linked to a different ``google_sub``.
        """
        ...

    async def save_last_login(self, user: User) -> None:
        """Persist ``user.last_login_at``."""
        ...

    async def save_preferred_language(self, user: User) -> None:
        """Persist ``user.preferred_language``."""
        ...


class UserAdminRepository(Protocol):
    async def list_users(self, query: UserListQuery) -> UserPage:
        """Return a page of accounts matching the filters, deleted ones excluded."""
        ...

    async def save_suspension(self, user: User, expected_status: AccountStatus) -> bool:
        """Persist ``user.status`` and the three suspension fields.

        Returns True if saved; False if the stored status was no longer
        ``expected_status``, or the account was deleted or does not exist.
        """
        ...
