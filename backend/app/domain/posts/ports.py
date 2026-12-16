import uuid
from collections.abc import Collection
from datetime import datetime
from typing import Protocol

from app.domain.posts.models import (
    CommentCursor,
    CommentRepositoryPage,
    Post,
    PostComment,
    PostCursor,
    PostLikeResult,
    PostRepositoryPage,
)
from app.domain.posts.votes import PhotoTally, PhotoVote


class PostRepository(Protocol):
    """Storage and retrieval port for community posts (general feed or event-linked).

    Last-write-wins (TG-66): ``update`` and ``delete`` are conditional writes. The
    condition ``stored updated_at <= write time`` is checked by the storage in the
    same statement that writes (``UPDATE/DELETE ... WHERE id = :id AND updated_at
    <= :t``), never by reading first and writing after: two writes that race must
    not both win (lesson of TG-80).
    """

    async def create(self, post: Post) -> Post:
        """Persist a new post and return the stored one.

        If ``post.client_id`` is set and the author already stored a post with it,
        nothing is stored and that post is returned: the unique (author, client_id)
        guarantees it also when two creates race.
        """
        ...

    async def get_by_id(
        self, post_id: uuid.UUID, *, reader_id: uuid.UUID | None = None
    ) -> Post | None:
        """Find a post by its id, computing ``liked_by_me`` for ``reader_id``."""
        ...

    async def update(self, post: Post, *, expected_version: int) -> Post:
        """Store the edit of an existing post, only if the stored version is
        ``expected_version`` (the one the edit was made from) and the stored
        ``updated_at`` is not newer than ``post.updated_at``.

        The version alone does not identify a text: two edits made from the same
        version both become the next one, so the second must not be saved or the
        moderation worker could approve a text it never evaluated (TG-81).

        Raises:
            StaleWriteError: the stored post has another version or is newer
                (``STALE_WRITE``); its ``current`` is the stored post.
            NotFoundError: the post does not exist (``POST_NOT_FOUND``).
        """
        ...

    async def delete(self, post_id: uuid.UUID, *, at: datetime | None = None) -> None:
        """Delete a post, only if its stored ``updated_at`` is not newer than ``at``.

        Without ``at`` the delete is unconditional and nothing happens if the post
        does not exist.

        Raises:
            StaleWriteError: with ``at``, the stored post is newer (``STALE_WRITE``);
                its ``current`` is the stored post.
            NotFoundError: with ``at``, the post does not exist (``POST_NOT_FOUND``).
        """
        ...

    async def list_by_event(
        self,
        event_id: uuid.UUID,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostRepositoryPage:
        """Return posts of an event, sorted newest first (created_at desc, id desc),
        cursor-paginated before the exclusive key."""
        ...

    async def list_feed(
        self,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostRepositoryPage:
        """Return community feed posts, sorted newest first (created_at desc, id desc),
        cursor-paginated before the exclusive key."""
        ...


class PostLikeRepository(Protocol):
    """Storage of likes on community posts (TG-859)."""

    async def add(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        """Record a like by ``user_id`` on ``post_id`` (idempotent)."""
        ...

    async def remove(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        """Remove a like by ``user_id`` on ``post_id`` (idempotent)."""
        ...


class PostCommentRepository(Protocol):
    """Storage and retrieval of comments on community posts (TG-859)."""

    async def create(self, comment: PostComment) -> PostComment:
        """Persist a new comment and return the stored one."""
        ...

    async def get_by_id(self, comment_id: uuid.UUID) -> PostComment | None:
        """Find a comment by its identifier."""
        ...

    async def delete(self, comment_id: uuid.UUID) -> None:
        """Delete a comment by its identifier."""
        ...

    async def list_by_post(
        self,
        post_id: uuid.UUID,
        *,
        before: CommentCursor | None = None,
        limit: int = 20,
    ) -> CommentRepositoryPage:
        """Return comments of a post, cursor-paginated before the exclusive key."""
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


class PhotoVoteNotifier(Protocol):
    """Tells the author of a photo that someone voted for it (TG-877)."""

    async def new_vote(
        self, voter_id: uuid.UUID, author_id: uuid.UUID, event_id: uuid.UUID
    ) -> None:
        """Best effort: never raises."""
        ...


class PhotoVoteRepository(Protocol):
    """Storage of the votes for the best photo of each event (TG-67).

    A person has one vote per event: the storage keeps one row per (event, user).
    Deleting a post deletes its votes.
    """

    async def cast(self, vote: PhotoVote) -> bool:
        """Store the vote, replacing the one the person had in that event. False
        when the vote was already for that photo, and nothing changes."""
        ...

    async def withdraw(self, event_id: uuid.UUID, user_id: uuid.UUID) -> None:
        """Remove the vote of ``user_id`` in ``event_id``; none is not an error."""
        ...

    async def tallies(
        self,
        event_id: uuid.UUID,
        viewer_id: uuid.UUID,
        post_ids: Collection[uuid.UUID],
    ) -> list[PhotoTally]:
        """The votes of each of ``post_ids`` that has any, and whether ``viewer_id``
        voted it. Posts hidden by moderation, not approved yet or without a photo do
        not count."""
        ...

    async def best(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> PhotoTally | None:
        """The photo of the event with the most votes (the oldest on a tie, then the
        lowest id), counted as in ``tallies``; None if no photo has votes."""
        ...
