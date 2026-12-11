import logging
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta

from app.application.shared.error_codes import FORBIDDEN, RATE_LIMITED
from app.application.shared.errors import (
    ExternalServiceError,
    ForbiddenError,
    PayloadTooLargeError,
    RateLimitedError,
)
from app.domain.shared.errors import NotFoundError
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE
from app.domain.stories.errors import STORY_LIFETIME, STORY_NOT_FOUND
from app.domain.stories.models import EventStory, StoryAuthor
from app.domain.stories.ports import (
    EventLookup,
    StoryCreateRateLimiter,
    StoryImageStore,
    StoryRepository,
)

logger = logging.getLogger(__name__)

# Expired stories the purge loads and removes at a time, so memory stays bounded.
PURGE_BATCH_SIZE = 500
# Margin over the lifetime before an image without a story counts as an orphan: the
# file is saved before its row, so a recent one may belong to an upload in progress.
ORPHAN_GRACE = timedelta(hours=1)


class StoryService:
    """Application use cases of the 24-hour event stories (TG-68).

    ``now`` is the clock: every expiry is decided with it, never with the system one.
    """

    def __init__(
        self,
        stories: StoryRepository,
        events: EventLookup,
        limiter: StoryCreateRateLimiter,
        images: StoryImageStore,
        now: Callable[[], datetime],
        purge_batch_size: int = PURGE_BATCH_SIZE,
    ) -> None:
        self._stories = stories
        self._events = events
        self._limiter = limiter
        self._images = images
        self._now = now
        self._purge_batch_size = purge_batch_size

    async def _ensure_event(self, event_id: uuid.UUID) -> None:
        if not await self._events.exists(event_id):
            raise NotFoundError("EVENT_NOT_FOUND", f"Event {event_id} does not exist")

    async def _check_create_rate(self, author_id: uuid.UUID) -> None:
        # Fail open: Redis is only a cache (ADR-0005), so a down counter must not
        # block publishing.
        try:
            allowed = await self._limiter.hit(author_id)
        except ExternalServiceError:
            logger.warning(
                "Story rate limiter unavailable; allowing the publication",
                exc_info=True,
            )
            return
        if not allowed:
            raise RateLimitedError(RATE_LIMITED)

    async def create_story(
        self, event_id: uuid.UUID, author: StoryAuthor, image: bytes
    ) -> EventStory:
        """Publish an image under an event, pending moderation, for 24 hours.

        The image is stored only once the event exists and the rate limit allows it,
        and removed again if the story cannot be saved.
        """
        if len(image) > IMAGE_MAX_BYTES:
            raise PayloadTooLargeError(
                IMAGE_TOO_LARGE, f"The image must be at most {IMAGE_MAX_BYTES} bytes"
            )
        await self._ensure_event(event_id)
        await self._check_create_rate(author.id)
        path = await self._images.save(image)
        try:
            story = EventStory.create(
                event_id=event_id, author=author, image_path=path, now=self._now()
            )
            return await self._stories.create(story)
        except Exception:
            await self._discard_image(path)
            raise

    async def _discard_image(self, path: str) -> None:
        # The story was never saved, so nothing points to the file: one left behind
        # only takes space, and it is logged instead of hiding the original error.
        try:
            await self._images.delete(path)
        except ExternalServiceError:
            logger.warning("Could not delete the image %s", path, exc_info=True)

    async def list_stories(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> list[EventStory]:
        """List the stories of an event that ``viewer_id`` can see now, newest first."""
        await self._ensure_event(event_id)
        return await self._stories.list_visible(event_id, viewer_id, self._now())

    async def delete_story(self, story_id: uuid.UUID, user_id: uuid.UUID) -> None:
        """Delete a story that has not expired, and its image. Only its author can.

        Raises:
            ExternalServiceError: ``MEDIA_UNAVAILABLE`` if the image cannot be removed;
                the story is then kept.
        """
        story = await self._stories.get_by_id(story_id)
        if story is None or story.is_expired(self._now()):
            raise NotFoundError(STORY_NOT_FOUND, f"Story {story_id} does not exist")
        if not story.is_author(user_id):
            raise ForbiddenError(FORBIDDEN, "Only the author can delete this story")
        # The file goes first: if it cannot be removed the story stays, so deleting it
        # again retries both; a file already gone is not an error.
        await self._images.delete(story.image_path)
        await self._stories.delete(story_id)

    async def _purge_story(self, story: EventStory) -> bool:
        try:
            await self._images.delete(story.image_path)
        except ExternalServiceError as error:
            # No exc_info: the chained OSError would carry the image path.
            logger.warning(
                "Could not delete the image of an expired story (%s); "
                "it is kept until the next purge",
                error.code,
            )
            return False
        await self._stories.delete(story.id)
        return True

    async def purge_expired(self) -> int:
        """Delete every expired story, whatever its status, and its image (TG-840).

        It works in batches of ``purge_batch_size`` so memory stays bounded.

        A story whose image cannot be removed is kept, so the next run retries it.
        The logs carry only counts and error codes: no ids, paths nor names.

        Returns:
            How many stories were deleted.
        """
        purged = 0
        now = self._now()
        after: uuid.UUID | None = None
        while True:
            batch = await self._stories.list_expired(now, self._purge_batch_size, after)
            for story in batch:
                if await self._purge_story(story):
                    purged += 1
            # The cursor moves past the stuck ones too, so they cannot loop forever.
            if len(batch) < self._purge_batch_size:
                break
            after = batch[-1].id
        logger.info("Purged %d expired stories", purged)
        await self._purge_orphan_images(now)
        return purged

    async def _purge_orphan_images(self, now: datetime) -> None:
        """Delete the images that no story points to (TG-68 review of PR #276).

        Deleting an event or an account removes its stories in cascade but not their
        files. A story lives ``STORY_LIFETIME``, so a file older than that plus a
        margin with no story is an orphan. Errors never reach the caller: the expired
        stories are already purged, and the next run tries again.
        """
        cutoff = now - STORY_LIFETIME - ORPHAN_GRACE
        try:
            candidates = await self._images.list_older_than(cutoff)
        except ExternalServiceError as error:
            logger.warning("Could not list the story images (%s)", error.code)
            return
        deleted = 0
        for start in range(0, len(candidates), PURGE_BATCH_SIZE):
            batch = candidates[start : start + PURGE_BATCH_SIZE]
            kept = await self._stories.existing_image_paths(batch)
            for path in batch:
                if path not in kept and await self._delete_orphan(path):
                    deleted += 1
        if deleted:
            logger.info("Deleted %d orphan story images", deleted)

    async def _delete_orphan(self, path: str) -> bool:
        try:
            await self._images.delete(path)
        except ExternalServiceError as error:
            # No path in the log (ADR-0022); the next run retries it.
            logger.warning("Could not delete an orphan story image (%s)", error.code)
            return False
        return True
