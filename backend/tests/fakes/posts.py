import uuid
from datetime import datetime

from app.application.shared.errors import ExternalServiceError
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import Post, PostCursor, PostRepositoryPage
from app.domain.shared.errors import NotFoundError, StaleWriteError


class FakePostRepository:
    """In-memory PostRepository for unit testing.

    Like the SQL one (TG-66): ``create`` with a ``client_id`` the author already
    used returns the stored post; ``update`` and ``delete`` only apply if the
    stored ``updated_at`` is not newer than the write time, and otherwise raise
    ``StaleWriteError`` with the stored post (``NotFoundError`` if it is gone).
    """

    def __init__(self, posts: list[Post] | None = None) -> None:
        self.posts: dict[uuid.UUID, Post] = {p.id: p for p in (posts or [])}

    async def create(self, post: Post) -> Post:
        if post.client_id is not None:
            existing = await self.find_by_client_id(post.author.id, post.client_id)
            if existing is not None:
                return existing
        self.posts[post.id] = post
        return post

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_id: uuid.UUID
    ) -> Post | None:
        return next(
            (
                post
                for post in self.posts.values()
                if post.author.id == author_id and post.client_id == client_id
            ),
            None,
        )

    def _stored(self, post_id: uuid.UUID) -> Post:
        stored = self.posts.get(post_id)
        if stored is None:
            raise NotFoundError(POST_NOT_FOUND, f"Post {post_id} does not exist")
        return stored

    async def get_by_id(self, post_id: uuid.UUID) -> Post | None:
        return self.posts.get(post_id)

    async def update(self, post: Post) -> Post:
        stored = self._stored(post.id)
        if post.updated_at < stored.updated_at:
            raise StaleWriteError("STALE_WRITE", current=stored)
        self.posts[post.id] = post
        return post

    async def delete(self, post_id: uuid.UUID, *, at: datetime | None = None) -> None:
        stored = self._stored(post_id)
        if at is not None and at < stored.updated_at:
            raise StaleWriteError("STALE_WRITE", current=stored)
        del self.posts[post_id]

    async def list_by_event(
        self,
        event_id: uuid.UUID,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
    ) -> PostRepositoryPage:
        matching = [p for p in self.posts.values() if p.event_id == event_id]
        # Sort newest first (created_at desc, id desc)
        matching.sort(key=lambda p: (p.created_at, p.id), reverse=True)
        if before is not None:
            matching = [
                p
                for p in matching
                if (p.created_at, p.id) < (before.created_at, before.id)
            ]
        slice_posts = matching[:limit]
        next_cursor = None
        if len(matching) > limit:
            last = slice_posts[-1]
            next_cursor = PostCursor(created_at=last.created_at, id=last.id)
        return PostRepositoryPage(posts=slice_posts, next_cursor=next_cursor)


class FakeRateLimiter:
    """PostWriteRateLimiter fake: allows, denies or fails, and records every hit."""

    def __init__(self, *, allowed: bool = True, fails: bool = False) -> None:
        self.allowed = allowed
        self.fails = fails
        self.hits: list[uuid.UUID] = []

    async def hit(self, user_id: uuid.UUID) -> bool:
        self.hits.append(user_id)
        if self.fails:
            raise ExternalServiceError("PUBSUB_UNAVAILABLE")
        return self.allowed
