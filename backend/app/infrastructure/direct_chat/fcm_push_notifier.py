import logging
import uuid
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.application.devices.device_service import PushService
from app.application.shared.errors import ApplicationError
from app.domain.devices.models import PushNotification
from app.domain.direct_chat.models import DirectMessage
from app.domain.notifications.ports import NotificationPreferenceRepository
from app.infrastructure.direct_chat.user_directory import SqlSenderNameLookup
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)

logger = logging.getLogger(__name__)

_FALLBACK_TITLE = "Perseida"
_BODY_MAX_LENGTH = 100
_PHOTO_BODY = "\U0001f4f7"


class SenderNameLookup(Protocol):
    """Display name of a user, to title the notification."""

    async def display_name(self, user_id: uuid.UUID) -> str | None: ...


class FcmPushNotifier:
    """PushNotifier that sends a direct message as a push over ``PushService``.

    Title: the sender's display name (``Perseida`` if unknown or the lookup fails).
    Body: the text, cut to 100 characters (99 plus an ellipsis). Data: the
    conversation id so the app can open it. Nothing is sent when the recipient
    turned off the notices of direct messages (TG-879), nor when that cannot be
    read.

    Best effort: the message is already stored, so a push failure (FCM down, no
    database) is logged as ONE warning and never raised. Logs carry the error code
    or class, never a device token.
    """

    def __init__(
        self,
        push_service: PushService,
        sender_names: SenderNameLookup,
        preferences: NotificationPreferenceRepository,
    ) -> None:
        self._push = push_service
        self._names = sender_names
        self._preferences = preferences

    async def notify(self, recipient_id: uuid.UUID, message: DirectMessage) -> None:
        try:
            preference = await self._preferences.get(recipient_id)
            # Never saved means every notice on.
            if preference is not None and not preference.direct_messages:
                return
            notification = PushNotification(
                title=await self._title(message.sender_id),
                # A photo with no text is announced by an icon (no language here).
                body=_shorten(message.text) if message.text else _PHOTO_BODY,
                data={"conversation_id": str(message.conversation_id)},
            )
            await self._push.send_to_user(recipient_id, notification)
        except Exception as exc:
            reason = (
                exc.code if isinstance(exc, ApplicationError) else type(exc).__name__
            )
            logger.warning("Push of a direct message not sent: %s", reason)

    async def _title(self, sender_id: uuid.UUID) -> str:
        try:
            name = await self._names.display_name(sender_id)
        except Exception as exc:
            logger.warning("Sender name not found for a push: %s", type(exc).__name__)
            return _FALLBACK_TITLE
        return name.strip() if name and name.strip() else _FALLBACK_TITLE


def _shorten(text: str) -> str:
    if len(text) <= _BODY_MAX_LENGTH:
        return text
    return text[: _BODY_MAX_LENGTH - 1] + "…"


def build_push_notifier(
    push_service: PushService, session_factory: async_sessionmaker[AsyncSession]
) -> FcmPushNotifier:
    """Wire the push notifier of the direct chat (outbox and REST/WS service)."""
    return FcmPushNotifier(
        push_service,
        SqlSenderNameLookup(session_factory),
        SqlNotificationPreferenceRepository(session_factory),
    )
