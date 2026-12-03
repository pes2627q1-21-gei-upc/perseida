import uuid

from app.application.shared.error_codes import MEDIA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.posts.errors import INVALID_IMAGE
from app.domain.posts.models import Post, PostCursor, PostRepositoryPage
from app.domain.shared.errors import ValidationError


class FakePostRepository:
    """In-memory PostRepository for unit testing."""

    def __init__(self, posts: list[Post] | None = None) -> None:
        self.posts: dict[uuid.UUID, Post] = {p.id: p for p in (posts or [])}

    async def create(self, post: Post) -> Post:
        self.posts[post.id] = post
        return post

    async def get_by_id(self, post_id: uuid.UUID) -> Post | None:
        return self.posts.get(post_id)

    async def update(self, post: Post) -> Post:
        self.posts[post.id] = post
        return post

    async def delete(self, post_id: uuid.UUID) -> None:
        self.posts.pop(post_id, None)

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


class FakeImageStore:
    """PostImageStore fake: keeps the paths of the files it would have on disk (TG-96)."""

    def __init__(self, *, invalid: bool = False, fails_delete: bool = False) -> None:
        self.invalid = invalid
        self.fails_delete = fails_delete
        self.files: dict[str, bytes] = {}
        self.deleted: list[str] = []

    async def save(self, data: bytes) -> str:
        if self.invalid:
            raise ValidationError(INVALID_IMAGE, "not an image")
        path = f"posts/{uuid.uuid7()}.jpg"
        self.files[path] = data
        return path

    async def delete(self, path: str) -> None:
        if self.fails_delete:
            raise ExternalServiceError(MEDIA_UNAVAILABLE)
        self.deleted.append(path)
        self.files.pop(path, None)
