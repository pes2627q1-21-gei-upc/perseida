"""Worker of the moderation queue (TG-81): one item at a time, fail-closed."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import (
    ModerationTarget,
    QueueItem,
    Verdict,
    retry_delay,
)
from app.domain.moderation.ports import (
    ContentEvaluator,
    ModeratedContent,
    ModerationQueue,
    StoredImages,
)
from app.domain.shared.errors import ValidationError

logger = logging.getLogger(__name__)


def _utc_now() -> datetime:
    return datetime.now(UTC)


class ModerationWorker:
    """Takes the queue one item at a time, in arrival order, and applies the
    verdict of the moderation service. Fail-closed: when the service is not
    available nothing is approved and the item waits for ``retry_delay``.

    ``evaluator`` None means moderation is off (``MODERATION_ENABLED=false``):
    everything queued is approved without calling the service.
    Logs carry no content: kind, ids, attempts and error codes only.
    """

    def __init__(
        self,
        queue: ModerationQueue,
        content: ModeratedContent,
        images: StoredImages,
        evaluator: ContentEvaluator | None,
        *,
        now: Callable[[], datetime] = _utc_now,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        poll_seconds: float = 1.0,
    ) -> None:
        self._queue = queue
        self._content = content
        self._images = images
        self._evaluator = evaluator
        self._now = now
        self._sleep = sleep
        self._poll_seconds = poll_seconds

    async def process_next(self) -> bool:
        """Process the next item due; False if there is none."""
        item = await self._queue.claim_next()
        if item is None:
            return False
        target = await self._content.load(item)
        if target is None:
            await self._queue.complete(item.id)
            return True
        try:
            verdict = await self._verdict(target)
        except ExternalServiceError as error:
            await self._postpone(item, error.code)
            return True
        # Completed only after the verdict: a crash in between takes the item
        # again, and ``load`` then finds nothing to wait for.
        await self._content.apply(item, verdict, now=self._now())
        await self._queue.complete(item.id)
        return True

    async def _verdict(self, target: ModerationTarget) -> Verdict:
        evaluator = self._evaluator
        if evaluator is None:
            return Verdict.ALLOW
        try:
            text = await evaluator.evaluate_text(target.text)
            if text.verdict is Verdict.FLAGGED or target.image_path is None:
                return text.verdict
            image = await self._images.read(target.image_path)
            if image is None:
                # Its file is gone: a person decides, it is never approved unseen.
                return Verdict.FLAGGED
            return (await evaluator.evaluate_image(image)).verdict
        except ValidationError:
            # MODERATION_REJECTED_INPUT: retrying would not change it, so a person
            # reviews it.
            return Verdict.FLAGGED

    async def _postpone(self, item: QueueItem, code: str) -> None:
        logger.warning(
            "moderation postponed: kind=%s content_id=%s attempts=%s code=%s",
            item.kind.value,
            item.content_id,
            item.attempts,
            code,
        )
        await self._queue.fail(item.id, self._now() + retry_delay(item.attempts))

    async def run(self) -> None:
        """Process forever; sleep ``poll_seconds`` when there is nothing to do
        or a step fails. Cancelling the task stops it."""
        while True:
            try:
                progressed = await self.process_next()
            except Exception:
                logger.exception("moderation worker step failed")
                progressed = False
            if not progressed:
                await self._sleep(self._poll_seconds)
