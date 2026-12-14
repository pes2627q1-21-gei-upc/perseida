import logging
import uuid

from app.application.devices.device_service import PushService
from app.application.shared.errors import ApplicationError
from app.domain.direct_chat.ports import UserBlockRepository
from app.domain.notifications.notices import build_photo_vote
from app.domain.notifications.ports import NotificationPreferenceRepository
from app.infrastructure.notifications.social_push import Accounts, SocialPush

logger = logging.getLogger(__name__)


class FcmPhotoVoteNotifier(SocialPush):
    """PhotoVoteNotifier that sends a push (TG-877).

    Nothing is sent when the author blocked the voter, nor when that cannot be
    checked: a notice would name somebody the author does not want to hear from.
    """

    def __init__(
        self,
        push_service: PushService,
        accounts: Accounts,
        preferences: NotificationPreferenceRepository,
        blocks: UserBlockRepository,
    ) -> None:
        super().__init__(push_service, accounts, preferences)
        self._blocks = blocks

    async def new_vote(
        self, voter_id: uuid.UUID, author_id: uuid.UUID, event_id: uuid.UUID
    ) -> None:
        try:
            if await self._blocks.is_blocked(author_id, voter_id):
                return
        except Exception as exc:
            reason = (
                exc.code if isinstance(exc, ApplicationError) else type(exc).__name__
            )
            logger.warning("Push of a notice not sent: %s", reason)
            return
        await self._send(
            author_id,
            voter_id,
            lambda preference: preference.photo_votes,
            lambda name, language: build_photo_vote(event_id, name, language),
        )
