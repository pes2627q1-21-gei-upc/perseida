import logging
import uuid

from pydantic import BaseModel, ConfigDict

from app.application.posts.cursors import decode_time_id_cursor, encode_time_id_cursor
from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import (
    ExternalServiceError,
    ForbiddenError,
    RateLimitedError,
)
from app.domain.posts.errors import (
    COMMENT_FORBIDDEN,
    COMMENT_NOT_FOUND,
    POST_NOT_FOUND,
)
from app.domain.posts.models import (
    CommentCursor,
    Post,
    PostAuthor,
    PostComment,
    PostLikeResult,
)
from app.domain.posts.ports import (
    PostCommentRepository,
    PostLikeRepository,
    PostRepository,
    PostWriteRateLimiter,
)
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus

logger = logging.getLogger(__name__)


class CommentPage(BaseModel):
    """A paginated page of comments with an opaque string cursor for the next page."""

    model_config = ConfigDict(frozen=True)

    comments: list[PostComment]
    next_cursor: str | None = None


class PostInteractionService:
    """Application use cases for likes and comments on community posts (TG-859)."""

    def __init__(
        self,
        posts: PostRepository,
        likes: PostLikeRepository,
        comments: PostCommentRepository,
        limiter: PostWriteRateLimiter,
    ) -> None:
        self._posts = posts
        self._likes = likes
        self._comments = comments
        self._limiter = limiter

    async def _require_approved_post(self, post_id: uuid.UUID) -> Post:
        post = await self._posts.get_by_id(post_id)
        if post is None or post.moderation_status is not ModerationStatus.APPROVED:
            raise NotFoundError(POST_NOT_FOUND, f"Post {post_id} does not exist")
        return post

    async def _check_write_rate(self, user_id: uuid.UUID) -> None:
        # Fail open: Redis is only a cache (ADR-0005), so a down counter
        # must not block commenting or deleting comments.
        try:
            allowed = await self._limiter.hit(user_id)
        except ExternalServiceError:
            logger.warning(
                "Post interaction rate limiter unavailable; allowing the write",
                exc_info=True,
            )
            return
        if not allowed:
            raise RateLimitedError(RATE_LIMITED)

    async def like_post(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        """Record a like by ``user_id`` on an approved post (idempotent)."""
        await self._check_write_rate(user_id)
        await self._require_approved_post(post_id)
        return await self._likes.add(post_id, user_id)

    async def unlike_post(
        self, post_id: uuid.UUID, user_id: uuid.UUID
    ) -> PostLikeResult:
        """Remove a like by ``user_id`` on an approved post (idempotent)."""
        await self._check_write_rate(user_id)
        await self._require_approved_post(post_id)
        return await self._likes.remove(post_id, user_id)

    async def create_comment(
        self, post_id: uuid.UUID, author: PostAuthor, text: str
    ) -> PostComment:
        """Create a plain-text comment on an approved post."""
        await self._check_write_rate(author.id)
        await self._require_approved_post(post_id)
        comment = PostComment.create(post_id=post_id, author=author, text=text)
        return await self._comments.create(comment)

    async def list_comments(
        self,
        post_id: uuid.UUID,
        *,
        cursor: str | None = None,
        limit: int = 20,
    ) -> CommentPage:
        """List comments of an approved post, cursor-paginated."""
        await self._require_approved_post(post_id)
        clamped_limit = max(1, min(limit, 50))
        before = None
        if cursor is not None:
            created_at, comment_id = decode_time_id_cursor(cursor)
            before = CommentCursor(created_at=created_at, id=comment_id)
        repo_page = await self._comments.list_by_post(
            post_id, before=before, limit=clamped_limit
        )
        next_cursor = (
            encode_time_id_cursor(
                repo_page.next_cursor.created_at, repo_page.next_cursor.id
            )
            if repo_page.next_cursor is not None
            else None
        )
        return CommentPage(comments=repo_page.comments, next_cursor=next_cursor)

    async def delete_comment(
        self, post_id: uuid.UUID, comment_id: uuid.UUID, author_id: uuid.UUID
    ) -> None:
        """Delete a comment on an approved post. Only its author is allowed."""
        await self._check_write_rate(author_id)
        await self._require_approved_post(post_id)
        comment = await self._comments.get_by_id(comment_id)
        if comment is None or comment.post_id != post_id:
            raise NotFoundError(
                COMMENT_NOT_FOUND, f"Comment {comment_id} does not exist"
            )
        if comment.author.id != author_id:
            raise ForbiddenError(
                COMMENT_FORBIDDEN, "Only the author can delete this comment"
            )
        await self._comments.delete(comment_id)
