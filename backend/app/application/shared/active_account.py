from typing import Protocol

from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.application.shared.errors import ForbiddenError, UnauthorizedError
from app.domain.shared.account import AccountStatus


class HasAccountStatus(Protocol):
    @property
    def account_status(self) -> AccountStatus: ...


def require_active[A: HasAccountStatus](account: A | None) -> A:
    """Return the account of a session if it can act, or raise.

    Raises:
        UnauthorizedError: INVALID_SESSION if the session points to no account.
        ForbiddenError: ACCOUNT_SUSPENDED (suspended or banned) or ACCOUNT_DELETED.
    """
    if account is None:
        raise UnauthorizedError(INVALID_SESSION)
    match account.account_status:
        case AccountStatus.ACTIVE:
            return account
        case AccountStatus.SUSPENDED | AccountStatus.BANNED:
            raise ForbiddenError(ACCOUNT_SUSPENDED)
        case AccountStatus.DELETED:
            raise ForbiddenError(ACCOUNT_DELETED)
