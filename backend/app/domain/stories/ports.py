import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Protocol

from app.domain.stories.models import EventStory


class StoryRepository(Protocol):
    """Storage and retrieval port for the 24-hour event stories."""

    async def create(self, story: EventStory) -> EventStory:
        """Persist a new story."""
        ...

    async def get_by_id(self, story_id: uuid.UUID) -> EventStory | None:
        """Find a story by its identifier, expired or not."""
        ...

    async def list_visible(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID, now: datetime
    ) -> list[EventStory]:
        """Return the stories of an event that ``viewer_id`` can see at ``now``.

        Only the ones not expired at ``now``, and of those the approved ones or the
        ones published by ``viewer_id``; newest first.
        """
        ...

    async def delete(self, story_id: uuid.UUID) -> None:
        """Delete a story by its identifier."""
        ...

    async def list_expired(
        self, now: datetime, limit: int, after: uuid.UUID | None = None
    ) -> list[EventStory]:
        """Return up to ``limit`` stories expired at ``now``, whatever their status.

        Ordered by identifier; ``after`` continues from the identifier of the last
        one of the previous batch (purge, in batches).
        """
        ...

    async def existing_image_paths(self, paths: Sequence[str]) -> set[str]:
        """Return which of ``paths`` are the image of a stored story, in any state.

        The purge uses it to tell the files that still have a story from the orphans.
        """
        ...


class EventLookup(Protocol):
    """Whether an event exists, the only thing the stories need from the events.

    Its own port keeps the stories independent of the events feature
    (backend-hexagonal); the events repository fulfils it by structure.
    """

    async def exists(self, event_id: uuid.UUID) -> bool:
        """Return whether an event with ``event_id`` is stored."""
        ...


class StoryImageStore(Protocol):
    """Where the images of the stories are kept."""

    async def save(self, data: bytes) -> str:
        """Check, shrink and re-encode an uploaded image, and keep it.

        Returns the path of the stored file, relative to the media root.

        Raises:
            ValidationError: if the data is not a valid image.
        """
        ...

    async def delete(self, path: str) -> None:
        """Remove a stored image; one that is already gone is not an error.

        Raises:
            ExternalServiceError: if the file cannot be removed.
        """
        ...

    async def list_older_than(self, cutoff: datetime) -> list[str]:
        """List the stored images last modified strictly before ``cutoff``.

        Paths are relative to the media root. Files still being written are left out.

        Raises:
            ExternalServiceError: if the images cannot be listed.
        """
        ...


class StoryCreateRateLimiter(Protocol):
    """Per-user counter that limits how often stories are published."""

    async def hit(self, user_id: uuid.UUID) -> bool:
        """Count one publication of ``user_id``; return False if the limit is exceeded.

        Raises:
            ExternalServiceError: if the counter is not available.
        """
        ...
