import logging
from collections.abc import Sequence

from app.domain.devices.models import PushNotification, PushResult

logger = logging.getLogger(__name__)


class DisabledPushSender:
    """PushSender used when FCM is not configured (criteri 10: the API still starts).

    It reports TRANSIENT_ERROR for every token, so ``PushService`` neither purges
    nor counts them. It warns ONCE, when it is built, and never on each send.
    """

    def __init__(self, reason: str = "FCM credentials are not configured") -> None:
        # The reason is a fixed text chosen by the builder, never the credentials.
        logger.warning("Push notifications are disabled: %s", reason)

    async def send(
        self, tokens: Sequence[str], notification: PushNotification
    ) -> dict[str, PushResult]:
        return {token: PushResult.TRANSIENT_ERROR for token in tokens}
