import logging
from collections.abc import Callable
from datetime import UTC, datetime

from app.application.devices.device_service import PushService
from app.application.shared.errors import ApplicationError
from app.domain.notifications.daily_image import daily_image_day
from app.domain.notifications.notices import build_daily_image
from app.domain.notifications.ports import (
    DailyImageAudience,
    DailyImageLog,
    DailyImageSource,
)

logger = logging.getLogger(__name__)


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _reason(exc: Exception) -> str:
    return exc.code if isinstance(exc, ApplicationError) else type(exc).__name__


class DailyImageNotificationService:
    """Announces the picture of the day, once per day (TG-878)."""

    def __init__(
        self,
        source: DailyImageSource,
        audience: DailyImageAudience,
        log: DailyImageLog,
        push: PushService,
        now: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._source = source
        self._audience = audience
        self._log = log
        self._push = push
        self._now = now

    async def run(self) -> None:
        """Send it if it is time, today's picture is out and it was not sent.

        Never raises. A failure before claiming the day is tried again on the next
        run; a push that fails for one user is not.
        """
        day = daily_image_day(self._now())
        if day is None:
            return
        try:
            if await self._log.was_sent(day) or await self._source.latest_date() != day:
                return
            recipients = await self._audience.recipients()
            if not await self._log.claim(day):
                return
        except Exception as exc:
            logger.warning("Picture of the day not announced: %s", _reason(exc))
            return
        for recipient in recipients:
            try:
                await self._push.send_to_user(
                    recipient.user_id, build_daily_image(day, recipient.language)
                )
            except Exception as exc:
                logger.warning("Push of the picture not sent: %s", _reason(exc))
