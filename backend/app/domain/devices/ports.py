import uuid
from collections.abc import Sequence
from typing import Protocol

from app.domain.devices.models import (
    DeviceRegistration,
    Platform,
    PushNotification,
    PushResult,
)


class DeviceRegistry(Protocol):
    """Durable storage of the push devices (PostgreSQL)."""

    async def register(
        self, user_id: uuid.UUID, token: str, platform: Platform
    ) -> DeviceRegistration:
        """Store the token for the user; a known token moves to this user.

        Idempotent: registering the same token again keeps one row and renews its
        ``updated_at``.

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        ...

    async def unregister(self, user_id: uuid.UUID, token: str) -> None:
        """Delete the token if it belongs to ``user_id``; unknown tokens are ignored.

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        ...

    async def unregister_by_google_sub(self, google_sub: str, token: str) -> None:
        """Delete the token if it belongs to the user with this Google ``sub``.

        Idempotent and independent of the account status, so a suspended or deleted
        account can still drop its device on logout; unknown values are ignored.

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        ...

    async def tokens_of(self, user_id: uuid.UUID) -> list[str]:
        """Return the tokens of every device of the user.

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        ...

    async def purge(self, tokens: Sequence[str]) -> None:
        """Delete these tokens whoever owns them (the provider rejected them).

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        ...


class PushSender(Protocol):
    """Sends push notifications to devices (FCM)."""

    async def send(
        self, tokens: Sequence[str], notification: PushNotification
    ) -> dict[str, PushResult]:
        """Send the notification to every token and return the outcome of each.

        A token the provider rejects is reported as INVALID_TOKEN, not raised.

        Raises:
            ExternalServiceError: PUSH_UNAVAILABLE if, in a real call, the provider
                cannot be reached, times out, or rejects the quota or credentials.
                Without push configured the sender does not raise: it returns
                TRANSIENT_ERROR for every token (the API starts without push).
        """
        ...
