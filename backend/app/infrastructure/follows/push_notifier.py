import logging
import uuid
from typing import Protocol

from app.application.devices.device_service import PushService
from app.application.shared.errors import ApplicationError
from app.domain.notifications.notices import build_new_follower
from app.domain.notifications.ports import NotificationPreferenceRepository
from app.domain.users.models import User

logger = logging.getLogger(__name__)


class Accounts(Protocol):
    """Read of an account: the language of the followed, the name of the follower."""

    async def get_by_id(self, user_id: uuid.UUID) -> User | None: ...


class FcmFollowerNotifier:
    """FollowerNotifier that sends a push over ``PushService``.

    Nothing is sent when the followed one turned off this notice (never saved
    means on). Best effort: the follow is already stored, so a failure is logged
    as ONE warning and never raised, with the error code or class only.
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

    async def new_follower(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> None:
        try:
            preference = await self._preferences.get(followed_id)
            if preference is not None and not preference.new_followers:
                return
            followed = await self._accounts.get_by_id(followed_id)
            if followed is None:
                return
            follower = await self._accounts.get_by_id(follower_id)
            notice = build_new_follower(
                follower_id,
                None if follower is None else follower.display_name,
                followed.preferred_language,
            )
            await self._push.send_to_user(followed_id, notice)
        except Exception as exc:
            reason = (
                exc.code if isinstance(exc, ApplicationError) else type(exc).__name__
            )
            logger.warning("Push of a new follower not sent: %s", reason)
