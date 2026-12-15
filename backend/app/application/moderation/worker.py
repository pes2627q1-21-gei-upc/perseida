"""Worker of the moderation queue (TG-81): one item at a time, fail-closed."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import (
    RETRY_MAX_DELAY,
    UNEXPECTED_FAILURE_LIMIT,
    ContentKind,
    ModerationTarget,
    QueueItem,
    Verdict,
    retry_delay,
)
from app.domain.moderation.ports import (
    ApprovedContentListener,
    ContentEvaluator,
    ModeratedContent,
    ModerationQueue,
    ModerationStatusNotifier,
    StoredImages,
)
from app.domain.shared.errors import ValidationError

logger = logging.getLogger(__name__)

# Kinds whose message may be only a photo (TG-949). Temporary, see ``_verdict``.
_PHOTO_ONLY_KINDS = frozenset({ContentKind.CHAT_MESSAGE, ContentKind.DIRECT_MESSAGE})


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
        listener: ApprovedContentListener,
        notifier: ModerationStatusNotifier,
        now: Callable[[], datetime] = _utc_now,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        poll_seconds: float = 1.0,
    ) -> None:
        self._queue = queue
        self._content = content
        self._images = images
        self._evaluator = evaluator
        self._listener = listener
        self._notifier = notifier
        self._now = now
        self._sleep = sleep
        self._poll_seconds = poll_seconds

    async def process_next(self) -> bool:
        """Process the next item due; False if there is none."""
        item = await self._queue.claim_next()
        if item is None:
            return False
        try:
            await self._process(item)
        except Exception as error:
            await self._after_unexpected(item, error)
        return True

    async def _process(self, item: QueueItem) -> None:
        target = await self._content.load(item)
        if target is None:
            await self._queue.complete(item.id)
            return
        try:
            verdict, category = await self._verdict(item.kind, target)
        except ExternalServiceError as error:
            await self._postpone(item, error.code)
            return
        # Completed only after the verdict: a crash in between takes the item
        # again, and ``load`` then finds nothing to wait for.
        await self._content.apply(item, verdict, now=self._now(), category=category)
        if verdict is Verdict.ALLOW:
            await self._tell_approved(item)
        await self._tell_author(item)
        await self._queue.complete(item.id)

    async def _tell_approved(self, item: QueueItem) -> None:
        try:
            await self._listener.approved(item.ref)
        except Exception as error:
            logger.warning(
                "approved content not announced: kind=%s content_id=%s error=%s",
                item.kind.value,
                item.content_id,
                type(error).__name__,
            )

    async def _tell_author(self, item: QueueItem) -> None:
        try:
            await self._notifier.resolved(item.ref)
        except Exception as error:
            logger.warning(
                "moderation status not told: kind=%s content_id=%s error=%s",
                item.kind.value,
                item.content_id,
                type(error).__name__,
            )

    async def _after_unexpected(self, item: QueueItem, error: Exception) -> None:
        """Postpone the item; from the 10th failure on, send it to human review so
        that one broken item never blocks the queue. Never approves. The log has
        no message nor traceback: they may carry the text."""
        logger.warning(
            "moderation step failed: kind=%s content_id=%s attempts=%s error=%s",
            item.kind.value,
            item.content_id,
            item.attempts,
            type(error).__name__,
        )
        if item.attempts + 1 < UNEXPECTED_FAILURE_LIMIT:
            await self._queue.fail(item.id, self._now() + retry_delay(item.attempts))
            return
        try:
            await self._content.apply(item, Verdict.FLAGGED, now=self._now())
            await self._tell_author(item)
            await self._queue.complete(item.id)
        except Exception as second:
            logger.error(
                "moderation review not saved: kind=%s content_id=%s error=%s",
                item.kind.value,
                item.content_id,
                type(second).__name__,
            )
            await self._queue.fail(item.id, self._now() + RETRY_MAX_DELAY)

    async def _verdict(
        self, kind: ContentKind, target: ModerationTarget
    ) -> tuple[Verdict, str | None]:
        """The verdict and, only for a flagged text, its category (TG-812)."""
        evaluator = self._evaluator
        if evaluator is None:
            return Verdict.ALLOW, None
        try:
            if (
                kind in _PHOTO_ONLY_KINDS
                and target.text == ""
                and not target.image_path
            ):
                # TEMPORARY (ADR-0053, TG-959): a chat photo with no caption has no
                # text to evaluate and its photo is not moderated yet. No other kind
                # gets this exception.
                return Verdict.ALLOW, None
            if target.text is not None:
                text = await evaluator.evaluate_text(target.text)
                if text.verdict is Verdict.FLAGGED:
                    return Verdict.FLAGGED, text.category
                if target.image_path is None:
                    return text.verdict, None
            if target.image_path is None:
                # Unreachable: a target always has a text or an image.
                return Verdict.FLAGGED, None
            image = await self._images.read(target.image_path)
            if image is None:
                # Its file is gone: a person decides, it is never approved unseen.
                return Verdict.FLAGGED, None
            return (await evaluator.evaluate_image(image)).verdict, None
        except ValidationError:
            # MODERATION_REJECTED_INPUT: retrying would not change it, so a person
            # reviews it.
            return Verdict.FLAGGED, None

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
            except Exception as error:
                logger.error(
                    "moderation worker step failed: error=%s", type(error).__name__
                )
                progressed = False
            if not progressed:
                await self._sleep(self._poll_seconds)
