"""The push of something another person did (TG-876, TG-877)."""

import logging
import uuid
from collections.abc import Callable
from typing import Protocol

from app.application.devices.device_service import PushService
from app.application.shared.errors import ApplicationError
from app.domain.devices.models import PushNotification
from app.domain.notifications.models import NotificationPreference
from app.domain.notifications.ports import NotificationPreferenceRepository
from app.domain.shared.language import Language
from app.domain.users.models import User

logger = logging.getLogger(__name__)


class Accounts(Protocol):
    """Read of an account: the language of the recipient, the name of the actor."""

    async def get_by_id(self, user_id: uuid.UUID) -> User | None: ...


class SocialPush:
    """Sends a notice about ``actor_id`` to ``recipient_id``.

    Nothing is sent when the recipient turned that notice off (never saved means
    on). Best effort: what caused it is already stored, so a failure is logged as
    ONE warning and never raised, with the error code or class only.
    """

    def __init__(
        self,
        push_service: PushService,
        accounts: Accounts,
        preferences: NotificationPreferenceRepository,
    ) -> None:
        self._push = push_service
        self._accounts = accounts
        self._preferences = preferences

    async def _send(
        self,
        recipient_id: uuid.UUID,
        actor_id: uuid.UUID,
        wanted: Callable[[NotificationPreference], bool],
        build: Callable[[str | None, Language], PushNotification],
    ) -> None:
        try:
            preference = await self._preferences.get(recipient_id)
            if preference is not None and not wanted(preference):
                return
            recipient = await self._accounts.get_by_id(recipient_id)
            if recipient is None:
                return
            actor = await self._accounts.get_by_id(actor_id)
            name = None if actor is None else actor.display_name
            notice = build(name, recipient.preferred_language)
            await self._push.send_to_user(recipient_id, notice)
        except Exception as exc:
            reason = (
                exc.code if isinstance(exc, ApplicationError) else type(exc).__name__
            )
            logger.warning("Push of a notice not sent: %s", reason)
