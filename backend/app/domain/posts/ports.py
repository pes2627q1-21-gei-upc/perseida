import uuid
from typing import Protocol

from app.domain.posts.models import Post, PostCursor, PostRepositoryPage


class PostRepository(Protocol):
    """Storage and retrieval port for event community posts."""

    async def create(self, post: Post) -> Post:
        """Persist a new post."""
        ...

    async def get_by_id(self, post_id: uuid.UUID) -> Post | None:
        """Find a post by its identifier."""
        ...

    async def update(self, post: Post) -> Post:
        """Update an existing post."""
        ...

    async def delete(self, post_id: uuid.UUID) -> None:
        """Delete a post by its identifier."""
        ...

    async def list_by_event(
        self,
        event_id: uuid.UUID,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
    ) -> PostRepositoryPage:
        """Return posts of an event, sorted newest first (created_at desc, id desc),
        cursor-paginated before the exclusive key."""
        ...


class EventLookup(Protocol):
    """Whether an event exists, the only thing the posts need from the events.

    Its own port keeps the posts independent of the events feature
    (backend-hexagonal); the events repository fulfils it by structure.
    """

    async def exists(self, event_id: uuid.UUID) -> bool:
        """Return whether an event with ``event_id`` is stored."""
        ...


class PostWriteRateLimiter(Protocol):
    """Per-user counter that limits how often posts are edited or deleted."""

    async def hit(self, user_id: uuid.UUID) -> bool:
        """Count one write of ``user_id``; return False if the limit is exceeded.

        Raises:
            ExternalServiceError: if the counter is not available.
        """
        ...


class PostImageStore(Protocol):
    """Where the images of the posts are kept (TG-96)."""

    async def save(self, data: bytes) -> str:
        """Check, shrink and re-encode an uploaded image, and keep it.

        Returns the path of the stored file, relative to the media root.

        Raises:
            ValidationError: ``INVALID_IMAGE`` if it is not a whole JPEG, PNG or WebP.
        """
        ...

    async def delete(self, path: str) -> None:
        """Remove a stored image; one that is already gone is not an error.

        Raises:
            ExternalServiceError: if the file cannot be removed.
        """
        ...
