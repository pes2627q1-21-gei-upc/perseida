import logging
import uuid
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict

from app.application.posts.cursors import decode_time_id_cursor, encode_time_id_cursor
from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import (
    ExternalServiceError,
    ForbiddenError,
    PayloadTooLargeError,
    RateLimitedError,
)
from app.domain.posts.errors import IMAGE_TOO_LARGE, POST_IMAGE_MAX_BYTES
from app.domain.posts.models import Post, PostAuthor, PostCursor
from app.domain.posts.ports import (
    EventLookup,
    PostImageStore,
    PostRepository,
    PostWriteRateLimiter,
)
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.last_write_wins import STALE_WRITE, effective_write_time

logger = logging.getLogger(__name__)


def _encode_cursor(cursor: PostCursor) -> str:
    return encode_time_id_cursor(cursor.created_at, cursor.id)


def _decode_cursor(value: str) -> PostCursor:
    created_at, post_id = decode_time_id_cursor(value)
    return PostCursor(created_at=created_at, id=post_id)


class PostPage(BaseModel):
    """A paginated page of posts with an opaque string cursor for the next page."""

    model_config = ConfigDict(frozen=True)

    posts: list[Post]
    next_cursor: str | None = None


class PostService:
    """Application use cases for community event posts."""

    def __init__(
        self,
        posts: PostRepository,
        events: EventLookup,
        limiter: PostWriteRateLimiter,
        images: PostImageStore,
    ) -> None:
        self._posts = posts
        self._events = events
        self._limiter = limiter
        self._images = images

    async def _check_write_rate(self, author_id: uuid.UUID) -> None:
        # Fail open: Redis is only a cache (ADR-0005), so a down counter
        # must not block editing or deleting posts.
        try:
            allowed = await self._limiter.hit(author_id)
        except ExternalServiceError:
            logger.warning(
                "Post write rate limiter unavailable; allowing the write",
                exc_info=True,
            )
            return
        if not allowed:
            raise RateLimitedError(RATE_LIMITED)

    async def create_post(
        self,
        event_id: uuid.UUID | None,
        author: PostAuthor,
        text: str,
        image: bytes | None = None,
        *,
        client_id: uuid.UUID | None = None,
    ) -> Post:
        """Create a new post (for an event or the general feed), with an optional image.

        The image is stored only once the event (when given) and the text are known
        to be valid, and removed again if the post cannot be saved. A resend with a
        ``client_id`` the author already used returns the post created the first time
        (TG-66), without storing another one.
        """
        await self._check_write_rate(author.id)
        if image is not None and len(image) > POST_IMAGE_MAX_BYTES:
            raise PayloadTooLargeError(
                IMAGE_TOO_LARGE,
                f"The image must be at most {POST_IMAGE_MAX_BYTES} bytes",
            )
        if event_id is not None and not await self._events.exists(event_id):
            raise NotFoundError("EVENT_NOT_FOUND", f"Event {event_id} does not exist")
        post = Post.create(
            event_id=event_id, author=author, text=text, client_id=client_id
        )
        if image is None:
            return await self._posts.create(post)
        path = await self._images.save(image)
        try:
            stored = await self._posts.create(
                post.model_copy(update={"image_path": path})
            )
        except Exception:
            await self._discard_image(path)
            raise
        # A resend: the post of the first time keeps its own image (TG-66).
        if stored.id != post.id:
            await self._discard_image(path)
        return stored

    async def _discard_image(self, path: str) -> None:
        # No post was saved with it, so nothing points to the file: one left behind only
        # takes space, and it is logged instead of hiding the original error.
        try:
            await self._images.delete(path)
        except ExternalServiceError:
            logger.warning("Could not delete the image %s", path, exc_info=True)

    async def list_posts(
        self,
        event_id: uuid.UUID,
        *,
        cursor: str | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostPage:
        """List posts of an event, sorted newest first, cursor-paginated."""
        if not await self._events.exists(event_id):
            raise NotFoundError("EVENT_NOT_FOUND", f"Event {event_id} does not exist")
        clamped_limit = max(1, min(limit, 50))
        decoded_cursor = _decode_cursor(cursor) if cursor is not None else None
        repo_page = await self._posts.list_by_event(
            event_id, before=decoded_cursor, limit=clamped_limit, reader_id=reader_id
        )
        next_cursor = (
            _encode_cursor(repo_page.next_cursor)
            if repo_page.next_cursor is not None
            else None
        )
        return PostPage(posts=repo_page.posts, next_cursor=next_cursor)

    async def list_feed(
        self,
        *,
        cursor: str | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostPage:
        """List community feed posts, sorted newest first, cursor-paginated."""
        clamped_limit = max(1, min(limit, 50))
        decoded_cursor = _decode_cursor(cursor) if cursor is not None else None
        repo_page = await self._posts.list_feed(
            before=decoded_cursor, limit=clamped_limit, reader_id=reader_id
        )
        next_cursor = (
            _encode_cursor(repo_page.next_cursor)
            if repo_page.next_cursor is not None
            else None
        )
        return PostPage(posts=repo_page.posts, next_cursor=next_cursor)

    async def update_post(
        self,
        post_id: uuid.UUID,
        author_id: uuid.UUID,
        new_text: str,
        *,
        client_updated_at: datetime | None = None,
    ) -> Post:
        """Submit a new text of a post for moderation. Only the author is allowed.

        An approved post keeps showing its text until the new one is approved;
        resubmitting the latest text saves nothing (TG-81).

        Last-write-wins (TG-66): the edit is stamped with ``client_updated_at``
        (capped at now; now if not given) and is applied only if the stored post
        is not newer.

        Raises:
            RateLimitedError: too many writes of the author.
            NotFoundError: the post does not exist.
            ForbiddenError: the post is not of ``author_id``.
            StaleWriteError: the stored post is newer than the edit or was edited
                after it was read.
        """
        await self._check_write_rate(author_id)
        post = await self._posts.get_by_id(post_id, reader_id=author_id)
        if post is None:
            raise NotFoundError("POST_NOT_FOUND", f"Post {post_id} does not exist")
        if post.author.id != author_id:
            raise ForbiddenError("POST_FORBIDDEN", "Only the author can edit this post")
        updated = post.submit_edit(
            new_text,
            at=effective_write_time(client_updated_at, datetime.now(UTC)),
        )
        if updated is post:
            return post
        # Saved only if nobody saved another edit since this one was read (TG-81).
        return await self._posts.update(updated, expected_version=post.version)

    async def delete_post(
        self,
        post_id: uuid.UUID,
        author_id: uuid.UUID,
        *,
        client_updated_at: datetime | None = None,
    ) -> None:
        """Delete an existing post and its image. Only the author is allowed.

        Last-write-wins (TG-66): the delete is applied only if the stored post is
        not newer than ``client_updated_at`` (capped at now; now if not given).

        Raises:
            RateLimitedError: too many writes of the author.
            NotFoundError: the post does not exist.
            ForbiddenError: the post is not of ``author_id``.
            StaleWriteError: the stored post is newer than the delete.
            ExternalServiceError: ``MEDIA_UNAVAILABLE`` if the image cannot be removed;
                the post is then kept.
        """
        await self._check_write_rate(author_id)
        post = await self._posts.get_by_id(post_id, reader_id=author_id)
        if post is None:
            raise NotFoundError("POST_NOT_FOUND", f"Post {post_id} does not exist")
        if post.author.id != author_id:
            raise ForbiddenError(
                "POST_FORBIDDEN", "Only the author can delete this post"
            )
        at = effective_write_time(client_updated_at, datetime.now(UTC))
        # Checked before touching the file: a stale delete keeps the post and its
        # image. The repository checks it again inside the DELETE.
        if at < post.updated_at:
            raise StaleWriteError(
                STALE_WRITE, "The post was changed after this write", current=post
            )
        # The file goes first: if it cannot be removed the post stays and the request
        # fails (MEDIA_UNAVAILABLE), so deleting it again retries both. The other way
        # round, a failed unlink would leave a public image with no row to find it.
        # A file already gone is not an error, so retrying after a failed row delete
        # works too.
        if post.image_path is not None:
            await self._images.delete(post.image_path)
        await self._posts.delete(post_id, at=at)
