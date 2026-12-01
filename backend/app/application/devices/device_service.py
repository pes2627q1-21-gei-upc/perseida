"""Application use cases for the push devices and the sending of notifications."""

import logging
import uuid

from app.domain.devices.models import (
    DeviceRegistration,
    Platform,
    PushNotification,
    PushResult,
)
from app.domain.devices.ports import DeviceRegistry, PushSender

logger = logging.getLogger(__name__)

_VISIBLE_TOKEN_CHARS = 6


class DeviceService:
    """Register and unregister the push devices of a user."""

    def __init__(self, registry: DeviceRegistry) -> None:
        self._registry = registry

    async def register(
        self, user_id: uuid.UUID, token: str, platform: Platform | str
    ) -> DeviceRegistration:
        """Register (or renew) the device token of the user.

        Raises:
            ValidationError: VALIDATION_ERROR if the token or platform is invalid.
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        # Validates before touching the database; the registry stores the clean form.
        device = DeviceRegistration.create(user_id, token, platform)
        return await self._registry.register(user_id, device.token, device.platform)

    async def unregister(self, user_id: uuid.UUID, token: str) -> None:
        """Remove the token of the user; unknown tokens are ignored.

        Raises:
            ExternalServiceError: DATABASE_UNAVAILABLE if the database is unavailable.
        """
        await self._registry.unregister(user_id, token.strip())

    async def unregister_quietly_by_google_sub(
        self, google_sub: str, token: str
    ) -> None:
        """Remove the token of the user with this Google ``sub`` on logout.

        A failure is logged and never raised: the session is already closed.
        """
        try:
            await self._registry.unregister_by_google_sub(google_sub, token.strip())
        except Exception as exc:
            # Never the whole token in the logs: only its last characters.
            tail = token.strip()[-_VISIBLE_TOKEN_CHARS:]
            logger.warning(
                "Could not unregister the device ...%s on logout: %s",
                tail,
                type(exc).__name__,
            )


class PushService:
    """Send a notification to every device of a user."""

    def __init__(self, registry: DeviceRegistry, sender: PushSender) -> None:
        self._registry = registry
        self._sender = sender

    async def send_to_user(
        self, user_id: uuid.UUID, notification: PushNotification
    ) -> int:
        """Send the notification to the devices of the user; return how many got it.

        Tokens the provider rejects are purged; temporary errors keep them.

        Raises:
            ExternalServiceError: PUSH_UNAVAILABLE if the provider is unreachable,
                DATABASE_UNAVAILABLE if the database is.
        """
        tokens = await self._registry.tokens_of(user_id)
        if not tokens:
            return 0
        results = await self._sender.send(tokens, notification)
        dead = [t for t, r in results.items() if r is PushResult.INVALID_TOKEN]
        if dead:
            await self._registry.purge(dead)
        return sum(1 for r in results.values() if r is PushResult.SENT)
