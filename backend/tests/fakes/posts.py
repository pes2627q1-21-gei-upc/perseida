import uuid
from collections.abc import Collection
from datetime import datetime

from app.application.shared.error_codes import MEDIA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.posts.errors import INVALID_IMAGE, POST_NOT_FOUND
from app.domain.posts.models import (
    CommentCursor,
    CommentRepositoryPage,
    Post,
    PostComment,
    PostCursor,
    PostLikeResult,
    PostRepositoryPage,
)
from app.domain.posts.votes import PhotoTally, PhotoVote, best_photo
from app.domain.shared.errors import NotFoundError, StaleWriteError, ValidationError
from app.domain.shared.moderation import ModerationStatus


class FakePostRepository:
    """In-memory PostRepository for unit testing.

    Like the SQL one (TG-66): ``create`` with a ``client_id`` the author already
    used returns the stored post; ``update`` and ``delete`` only apply if the
    stored ``updated_at`` is not newer than the write time (and, for ``update``, the
    stored version is the one the edit was made from), and otherwise raise
    ``StaleWriteError`` with the stored post (``NotFoundError`` if it is gone).
    """

    def __init__(self, posts: list[Post] | None = None) -> None:
        self.posts: dict[uuid.UUID, Post] = {p.id: p for p in (posts or [])}

    async def create(self, post: Post) -> Post:
        if post.client_id is not None:
            existing = next(
                (
                    stored
                    for stored in self.posts.values()
                    if stored.author.id == post.author.id
                    and stored.client_id == post.client_id
                ),
                None,
            )
            if existing is not None:
                return existing
        self.posts[post.id] = post
        return post

    def _stored(self, post_id: uuid.UUID) -> Post:
        stored = self.posts.get(post_id)
        if stored is None:
            raise NotFoundError(POST_NOT_FOUND, f"Post {post_id} does not exist")
        return stored

    async def get_by_id(
        self, post_id: uuid.UUID, *, reader_id: uuid.UUID | None = None
    ) -> Post | None:
        _ = reader_id
        return self.posts.get(post_id)

    async def update(self, post: Post, *, expected_version: int) -> Post:
        stored = self._stored(post.id)
        if post.updated_at < stored.updated_at or stored.version != expected_version:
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
        reader_id: uuid.UUID | None = None,
    ) -> PostRepositoryPage:
        # TG-81 (#711): the others read only the approved posts; the author, hers.
        # Without a reader (a caller that does not pass it) nothing is filtered, so
        # the tests of the filter catch a service that forgets to pass it.
        matching = [
            p
            for p in self.posts.values()
            if p.event_id == event_id
            and (
                reader_id is None
                or p.moderation_status is ModerationStatus.APPROVED
                or p.author.id == reader_id
            )
        ]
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

    async def list_feed(
        self,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostRepositoryPage:
        matching = [
            p
            for p in self.posts.values()
            if p.moderation_status is ModerationStatus.APPROVED
            or p.author.id == reader_id
        ]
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
    """PostImageStore fake: the files it would have on disk, by path (TG-96)."""

    def __init__(
        self,
        *,
        invalid: bool = False,
        fails_delete: bool = False,
        fails_read: bool = False,
    ) -> None:
        self.invalid = invalid
        self.fails_delete = fails_delete
        self.fails_read = fails_read
        self.files: dict[str, bytes] = {}
        self.deleted: list[str] = []
        self.read_paths: list[str] = []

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

    async def read(self, path: str) -> bytes | None:
        # TG-81: the moderation worker reads the image of a post to evaluate it
        self.read_paths.append(path)
        if self.fails_read:
            raise ExternalServiceError(MEDIA_UNAVAILABLE)
        return self.files.get(path)


class FakePhotoVoteRepository:
    """PhotoVoteRepository fake over a FakePostRepository (TG-67): one vote per
    (event, user); like the SQL one, posts that are gone, hidden or without a photo
    do not count."""

    def __init__(
        self, posts: FakePostRepository, hidden: set[uuid.UUID] | None = None
    ) -> None:
        self.posts = posts
        self.hidden = hidden or set()
        self.votes: dict[tuple[uuid.UUID, uuid.UUID], PhotoVote] = {}

    async def cast(self, vote: PhotoVote) -> bool:
        previous = self.votes.get((vote.event_id, vote.user_id))
        if previous is not None and previous.post_id == vote.post_id:
            return False
        self.votes[(vote.event_id, vote.user_id)] = vote
        return True

    async def withdraw(self, event_id: uuid.UUID, user_id: uuid.UUID) -> None:
        self.votes.pop((event_id, user_id), None)

    async def tallies(
        self,
        event_id: uuid.UUID,
        viewer_id: uuid.UUID,
        post_ids: Collection[uuid.UUID],
    ) -> list[PhotoTally]:
        wanted = set(post_ids)
        return [t for t in self._all(event_id, viewer_id) if t.post_id in wanted]

    async def best(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> PhotoTally | None:
        return best_photo(self._all(event_id, viewer_id))

    def _all(self, event_id: uuid.UUID, viewer_id: uuid.UUID) -> list[PhotoTally]:
        counts: dict[uuid.UUID, PhotoTally] = {}
        for vote in self.votes.values():
            post = self.posts.posts.get(vote.post_id)
            if (
                vote.event_id != event_id
                or post is None
                or post.image_path is None
                or post.id in self.hidden
                or post.moderation_status is not ModerationStatus.APPROVED
            ):
                continue
            tally = counts.get(post.id) or PhotoTally(
                post_id=post.id, created_at=post.created_at, votes=0
            )
            counts[post.id] = tally.model_copy(
                update={
                    "votes": tally.votes + 1,
                    "voted_by_me": tally.voted_by_me or vote.user_id == viewer_id,
                }
            )
        return list(counts.values())


class FakePostLikeRepository:
    """In-memory PostLikeRepository for unit testing (TG-859)."""

    def __init__(self) -> None:
        self.likes: dict[uuid.UUID, set[uuid.UUID]] = {}

    async def add(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        users = self.likes.setdefault(post_id, set())
        users.add(user_id)
        return PostLikeResult(likes_count=len(users), liked_by_me=True)

    async def remove(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        users = self.likes.get(post_id)
        if users is not None:
            users.discard(user_id)
        count = len(users) if users is not None else 0
        return PostLikeResult(likes_count=count, liked_by_me=False)


class FakePostCommentRepository:
    """In-memory PostCommentRepository for unit testing (TG-859)."""

    def __init__(self, comments: list[PostComment] | None = None) -> None:
        self.comments: dict[uuid.UUID, PostComment] = {
            c.id: c for c in (comments or [])
        }

    async def create(self, comment: PostComment) -> PostComment:
        self.comments[comment.id] = comment
        return comment

    async def get_by_id(self, comment_id: uuid.UUID) -> PostComment | None:
        return self.comments.get(comment_id)

    async def delete(self, comment_id: uuid.UUID) -> None:
        self.comments.pop(comment_id, None)

    async def list_by_post(
        self,
        post_id: uuid.UUID,
        *,
        before: CommentCursor | None = None,
        limit: int = 20,
    ) -> CommentRepositoryPage:
        matching = [c for c in self.comments.values() if c.post_id == post_id]
        matching.sort(key=lambda c: (c.created_at, c.id), reverse=True)
        if before is not None:
            matching = [
                c
                for c in matching
                if (c.created_at, c.id) < (before.created_at, before.id)
            ]
        slice_comments = matching[:limit]
        next_cursor = None
        if len(matching) > limit:
            last = slice_comments[-1]
            next_cursor = CommentCursor(created_at=last.created_at, id=last.id)
        return CommentRepositoryPage(comments=slice_comments, next_cursor=next_cursor)
