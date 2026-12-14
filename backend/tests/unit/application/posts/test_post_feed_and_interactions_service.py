"""Unit tests for the general posts feed and post interactions services (TG-859)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.application.posts.post_interaction_service import (
    CommentPage,
    PostInteractionService,
)
from app.application.posts.post_service import PostService
from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import ForbiddenError, RateLimitedError
from app.domain.posts.errors import (
    COMMENT_FORBIDDEN,
    COMMENT_MAX_LENGTH,
    COMMENT_NOT_FOUND,
    COMMENT_TEXT_EMPTY,
    COMMENT_TEXT_TOO_LONG,
    POST_NOT_FOUND,
)
from app.domain.posts.models import Post, PostAuthor, PostComment
from app.domain.shared.errors import NotFoundError, ValidationError
from app.domain.shared.moderation import ModerationStatus
from tests.fakes.posts import (
    FakeImageStore,
    FakePostCommentRepository,
    FakePostLikeRepository,
    FakePostRepository,
    FakeRateLimiter,
)

NOW = datetime(2026, 12, 14, 21, 0, tzinfo=UTC)
EVENT_ID = uuid.uuid7()
AUTHOR_ID = uuid.uuid7()
OTHER_USER_ID = uuid.uuid7()
READER_ID = uuid.uuid7()
AUTHOR = PostAuthor(id=AUTHOR_ID, name="Estel Observadora")
OTHER_AUTHOR = PostAuthor(id=OTHER_USER_ID, name="Oriol Fotògraf")

UNAPPROVED_STATUSES = [
    ModerationStatus.PENDING,
    ModerationStatus.IN_REVIEW,
    ModerationStatus.REJECTED,
]


class SpyEventLookup:
    """EventLookup fake that records every event existence check (TG-859)."""

    def __init__(self, valid_ids: set[uuid.UUID] | None = None) -> None:
        self._valid_ids = valid_ids or set()
        self.calls: list[uuid.UUID] = []

    async def exists(self, event_id: uuid.UUID) -> bool:
        self.calls.append(event_id)
        return event_id in self._valid_ids


def _make_post(
    *,
    event_id: uuid.UUID | None = None,
    author: PostAuthor = AUTHOR,
    text: str = "Cel clar aquesta nit",
    status: ModerationStatus = ModerationStatus.APPROVED,
    created_at: datetime = NOW,
) -> Post:
    return Post(
        id=uuid.uuid7(),
        event_id=event_id,
        author=author,
        text=text,
        created_at=created_at,
        updated_at=created_at,
        moderation_status=status,
    )


def _make_comment(
    post_id: uuid.UUID,
    *,
    author: PostAuthor = AUTHOR,
    text: str = "Molt bona observació!",
    created_at: datetime = NOW,
) -> PostComment:
    return PostComment.create(
        post_id=post_id,
        author=author,
        text=text,
        now=created_at,
    )


@pytest.fixture
def post_repo() -> FakePostRepository:
    return FakePostRepository()


@pytest.fixture
def event_lookup() -> SpyEventLookup:
    return SpyEventLookup(valid_ids={EVENT_ID})


@pytest.fixture
def limiter() -> FakeRateLimiter:
    return FakeRateLimiter()


@pytest.fixture
def images() -> FakeImageStore:
    return FakeImageStore()


@pytest.fixture
def like_repo() -> FakePostLikeRepository:
    return FakePostLikeRepository()


@pytest.fixture
def comment_repo() -> FakePostCommentRepository:
    return FakePostCommentRepository()


@pytest.fixture
def post_service(
    post_repo: FakePostRepository,
    event_lookup: SpyEventLookup,
    limiter: FakeRateLimiter,
    images: FakeImageStore,
) -> PostService:
    return PostService(post_repo, event_lookup, limiter, images)


@pytest.fixture
def interaction_service(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
    limiter: FakeRateLimiter,
) -> PostInteractionService:
    return PostInteractionService(post_repo, like_repo, comment_repo, limiter)


# --- PostService.create_post sense esdeveniment (TG-859) ---


async def test_tg859_create_post_without_event_does_not_lookup_event(
    post_service: PostService,
    post_repo: FakePostRepository,
    event_lookup: SpyEventLookup,
) -> None:
    """TG-859: creating a feed post skips EventLookup and stores event_id=None."""
    post = await post_service.create_post(
        event_id=None,
        author=AUTHOR,
        text="  Via Làctia visible des del Pirineu!  ",
    )

    assert post.event_id is None
    assert post.text == "Via Làctia visible des del Pirineu!"
    assert post.id in post_repo.posts
    assert event_lookup.calls == []


async def test_tg859_create_post_without_event_supports_optional_image(
    post_service: PostService,
    event_lookup: SpyEventLookup,
    images: FakeImageStore,
) -> None:
    """TG-859: a general-feed post can include an image without querying EventLookup."""
    post = await post_service.create_post(
        event_id=None,
        author=AUTHOR,
        text="Foto de la Lluna",
        image=b"\xff\xd8\xff\xe0fake-jpeg",
    )

    assert post.event_id is None
    assert post.image_path is not None
    assert post.image_path in images.files
    assert event_lookup.calls == []


async def test_tg859_create_post_without_event_is_idempotent_with_client_id(
    post_service: PostService,
    post_repo: FakePostRepository,
    event_lookup: SpyEventLookup,
) -> None:
    """TG-859: resending with the same client_id returns the first general-feed post."""
    client_id = uuid.uuid7()
    first = await post_service.create_post(
        event_id=None,
        author=AUTHOR,
        text="Primera observació",
        client_id=client_id,
    )
    second = await post_service.create_post(
        event_id=None,
        author=AUTHOR,
        text="Primera observació",
        client_id=client_id,
    )

    assert second.id == first.id
    assert len(post_repo.posts) == 1
    assert event_lookup.calls == []


async def test_tg859_create_post_with_missing_event_id_still_raises_not_found(
    post_service: PostService,
    event_lookup: SpyEventLookup,
) -> None:
    """TG-859: when event_id is provided, EventLookup is still verified."""
    missing = uuid.uuid7()
    with pytest.raises(NotFoundError) as exc:
        await post_service.create_post(
            event_id=missing,
            author=AUTHOR,
            text="Text amb esdeveniment inexistent",
        )

    assert exc.value.code == "EVENT_NOT_FOUND"
    assert event_lookup.calls == [missing]


async def test_tg859_create_post_enforces_write_rate_limit(
    post_repo: FakePostRepository,
    event_lookup: SpyEventLookup,
    images: FakeImageStore,
) -> None:
    """TG-859: create_post enforces PostWriteRateLimiter before saving or looking up."""
    denied_limiter = FakeRateLimiter(allowed=False)
    service = PostService(post_repo, event_lookup, denied_limiter, images)

    with pytest.raises(RateLimitedError) as exc:
        await service.create_post(
            event_id=None,
            author=AUTHOR,
            text="Publicació bloquejada pel rate limit",
        )

    assert exc.value.code == RATE_LIMITED
    assert denied_limiter.hits == [AUTHOR_ID]
    assert post_repo.posts == {}
    assert event_lookup.calls == []


async def test_tg859_create_post_fails_open_when_rate_limiter_unavailable(
    post_repo: FakePostRepository,
    event_lookup: SpyEventLookup,
    images: FakeImageStore,
) -> None:
    """TG-859: create_post fails open when the rate limiter fails."""
    failing_limiter = FakeRateLimiter(fails=True)
    service = PostService(post_repo, event_lookup, failing_limiter, images)

    post = await service.create_post(
        event_id=None,
        author=AUTHOR,
        text="Publicació permesa amb limiter caigut",
    )

    assert failing_limiter.hits == [AUTHOR_ID]
    assert post.id in post_repo.posts


# --- PostService.list_feed (TG-859) ---


async def test_tg859_list_feed_merges_event_and_standalone_posts_by_visibility(
    post_service: PostService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: list_feed merges event and standalone posts visible to reader_id."""
    standalone = _make_post(
        event_id=None,
        author=OTHER_AUTHOR,
        status=ModerationStatus.APPROVED,
        created_at=NOW,
    )
    with_event = _make_post(
        event_id=EVENT_ID,
        author=OTHER_AUTHOR,
        status=ModerationStatus.APPROVED,
        created_at=NOW + timedelta(minutes=1),
    )
    own_pending = _make_post(
        event_id=None,
        author=AUTHOR,
        status=ModerationStatus.PENDING,
        created_at=NOW + timedelta(minutes=2),
    )
    others_pending = _make_post(
        event_id=None,
        author=OTHER_AUTHOR,
        status=ModerationStatus.PENDING,
        created_at=NOW + timedelta(minutes=3),
    )
    for post in (standalone, with_event, own_pending, others_pending):
        await post_repo.create(post)

    page = await post_service.list_feed(reader_id=AUTHOR_ID)

    assert [p.id for p in page.posts] == [own_pending.id, with_event.id, standalone.id]
    assert page.next_cursor is None


async def test_tg859_list_feed_paginates_with_cursor(
    post_service: PostService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: list_feed paginates newest-first without gaps or duplicates."""
    posts = [
        _make_post(
            event_id=None if i % 2 == 0 else EVENT_ID,
            created_at=NOW + timedelta(minutes=i),
        )
        for i in range(5)
    ]
    for post in posts:
        await post_repo.create(post)

    first = await post_service.list_feed(limit=2, reader_id=READER_ID)
    assert [p.id for p in first.posts] == [posts[4].id, posts[3].id]
    assert first.next_cursor is not None

    second = await post_service.list_feed(
        cursor=first.next_cursor, limit=2, reader_id=READER_ID
    )
    assert [p.id for p in second.posts] == [posts[2].id, posts[1].id]
    assert second.next_cursor is not None

    third = await post_service.list_feed(
        cursor=second.next_cursor, limit=2, reader_id=READER_ID
    )
    assert [p.id for p in third.posts] == [posts[0].id]
    assert third.next_cursor is None


async def test_tg859_list_feed_clamps_limit_between_1_and_50(
    post_service: PostService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: list_feed clamps limit < 1 to 1 and limit > 50 to 50."""
    for i in range(55):
        await post_repo.create(_make_post(created_at=NOW + timedelta(seconds=i)))

    low_page = await post_service.list_feed(limit=0, reader_id=READER_ID)
    assert len(low_page.posts) == 1
    assert low_page.next_cursor is not None

    negative_page = await post_service.list_feed(limit=-10, reader_id=READER_ID)
    assert len(negative_page.posts) == 1

    high_page = await post_service.list_feed(limit=100, reader_id=READER_ID)
    assert len(high_page.posts) == 50
    assert high_page.next_cursor is not None


async def test_tg859_list_feed_rejects_invalid_cursor(
    post_service: PostService,
) -> None:
    """TG-859: list_feed raises INVALID_CURSOR on malformed cursors."""
    with pytest.raises(ValidationError) as exc:
        await post_service.list_feed(cursor="not-a-valid-cursor", reader_id=READER_ID)

    assert exc.value.code == "INVALID_CURSOR"


# --- CommentPage (TG-859) ---


def test_tg859_comment_page_is_frozen() -> None:
    """TG-859: CommentPage is an immutable DTO."""
    page = CommentPage(comments=[], next_cursor=None)

    with pytest.raises(PydanticValidationError):
        page.next_cursor = "abc"  # type: ignore[misc]


# --- PostInteractionService: likes (TG-859) ---


async def test_tg859_like_and_unlike_post_are_idempotent_and_update_count(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: liking/unliking an approved post is idempotent with exact counts."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)

    r1 = await interaction_service.like_post(post.id, AUTHOR_ID)
    assert r1.likes_count == 1
    assert r1.liked_by_me is True

    r2 = await interaction_service.like_post(post.id, AUTHOR_ID)
    assert r2.likes_count == 1
    assert r2.liked_by_me is True

    r3 = await interaction_service.like_post(post.id, OTHER_USER_ID)
    assert r3.likes_count == 2
    assert r3.liked_by_me is True

    r4 = await interaction_service.unlike_post(post.id, AUTHOR_ID)
    assert r4.likes_count == 1
    assert r4.liked_by_me is False

    r5 = await interaction_service.unlike_post(post.id, AUTHOR_ID)
    assert r5.likes_count == 1
    assert r5.liked_by_me is False


async def test_tg859_like_and_unlike_missing_post_raise_not_found(
    interaction_service: PostInteractionService,
) -> None:
    """TG-859: liking or unliking a non-existent post raises POST_NOT_FOUND."""
    missing_id = uuid.uuid7()

    with pytest.raises(NotFoundError) as exc_like:
        await interaction_service.like_post(missing_id, AUTHOR_ID)
    assert exc_like.value.code == POST_NOT_FOUND

    with pytest.raises(NotFoundError) as exc_unlike:
        await interaction_service.unlike_post(missing_id, AUTHOR_ID)
    assert exc_unlike.value.code == POST_NOT_FOUND


@pytest.mark.parametrize("status", UNAPPROVED_STATUSES)
async def test_tg859_like_and_unlike_unapproved_post_raise_not_found(
    status: ModerationStatus,
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: non-approved posts cannot be liked or unliked (POST_NOT_FOUND)."""
    post = _make_post(status=status)
    await post_repo.create(post)

    with pytest.raises(NotFoundError) as exc_like:
        await interaction_service.like_post(post.id, AUTHOR_ID)
    assert exc_like.value.code == POST_NOT_FOUND

    with pytest.raises(NotFoundError) as exc_unlike:
        await interaction_service.unlike_post(post.id, AUTHOR_ID)
    assert exc_unlike.value.code == POST_NOT_FOUND


async def test_tg859_like_and_unlike_enforce_rate_limit(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: like_post and unlike_post raise RATE_LIMITED when limiter denies."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    service = PostInteractionService(
        post_repo, like_repo, comment_repo, FakeRateLimiter(allowed=False)
    )

    with pytest.raises(RateLimitedError) as exc_like:
        await service.like_post(post.id, AUTHOR_ID)
    assert exc_like.value.code == RATE_LIMITED

    with pytest.raises(RateLimitedError) as exc_unlike:
        await service.unlike_post(post.id, AUTHOR_ID)
    assert exc_unlike.value.code == RATE_LIMITED
    assert like_repo.likes == {}


async def test_tg859_like_and_unlike_fail_open_when_rate_limiter_unavailable(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: like_post and unlike_post fail open if the rate limiter fails."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    failing_limiter = FakeRateLimiter(fails=True)
    service = PostInteractionService(
        post_repo, like_repo, comment_repo, failing_limiter
    )

    liked = await service.like_post(post.id, AUTHOR_ID)
    assert (liked.likes_count, liked.liked_by_me) == (1, True)

    unliked = await service.unlike_post(post.id, AUTHOR_ID)
    assert (unliked.likes_count, unliked.liked_by_me) == (0, False)
    assert failing_limiter.hits == [AUTHOR_ID, AUTHOR_ID]


# --- PostInteractionService: create_comment (TG-859) ---


async def test_tg859_create_comment_persists_valid_comment_on_approved_post(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
    limiter: FakeRateLimiter,
) -> None:
    """TG-859: create_comment validates, rate-limits, and stores a comment."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)

    comment = await interaction_service.create_comment(
        post.id, OTHER_AUTHOR, "  Quina passada de foto!  "
    )

    assert comment.post_id == post.id
    assert comment.author == OTHER_AUTHOR
    assert comment.text == "Quina passada de foto!"
    assert comment.id in comment_repo.comments
    assert limiter.hits == [OTHER_USER_ID]


@pytest.mark.parametrize(
    ("bad_text", "expected_code"),
    [
        pytest.param("   ", COMMENT_TEXT_EMPTY, id="blank"),
        pytest.param("x" * (COMMENT_MAX_LENGTH + 1), COMMENT_TEXT_TOO_LONG, id="long"),
    ],
)
async def test_tg859_create_comment_rejects_invalid_text(
    bad_text: str,
    expected_code: str,
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: create_comment rejects empty or >500-char text without storing."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)

    with pytest.raises(ValidationError) as exc:
        await interaction_service.create_comment(post.id, AUTHOR, bad_text)

    assert exc.value.code == expected_code
    assert comment_repo.comments == {}


@pytest.mark.parametrize("status", [None, *UNAPPROVED_STATUSES])
async def test_tg859_create_comment_on_missing_or_unapproved_post_raises_not_found(
    status: ModerationStatus | None,
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: commenting on a missing or unapproved post raises POST_NOT_FOUND."""
    if status is None:
        post_id = uuid.uuid7()
    else:
        post = _make_post(status=status)
        await post_repo.create(post)
        post_id = post.id

    with pytest.raises(NotFoundError) as exc:
        await interaction_service.create_comment(post_id, AUTHOR, "Hola")

    assert exc.value.code == POST_NOT_FOUND
    assert comment_repo.comments == {}


async def test_tg859_create_comment_enforces_rate_limit(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: create_comment raises RATE_LIMITED when the rate limiter denies."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    service = PostInteractionService(
        post_repo, like_repo, comment_repo, FakeRateLimiter(allowed=False)
    )

    with pytest.raises(RateLimitedError) as exc:
        await service.create_comment(post.id, AUTHOR, "Comentari")

    assert exc.value.code == RATE_LIMITED
    assert comment_repo.comments == {}


async def test_tg859_create_comment_fails_open_when_rate_limiter_unavailable(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: create_comment fails open when the rate limiter fails."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    service = PostInteractionService(
        post_repo, like_repo, comment_repo, FakeRateLimiter(fails=True)
    )

    comment = await service.create_comment(post.id, AUTHOR, "Comentari permès")

    assert comment.id in comment_repo.comments


# --- PostInteractionService: list_comments (TG-859) ---


async def test_tg859_list_comments_paginates_by_cursor_and_isolates_post(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: list_comments paginates comments of the target post only."""
    post = _make_post(status=ModerationStatus.APPROVED)
    other_post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    await post_repo.create(other_post)

    comments = [
        _make_comment(post.id, text=f"C{i}", created_at=NOW + timedelta(minutes=i))
        for i in range(4)
    ]
    for comment in comments:
        await comment_repo.create(comment)
    await comment_repo.create(
        _make_comment(other_post.id, text="D'un altre post", created_at=NOW)
    )

    first = await interaction_service.list_comments(post.id, limit=2)
    assert [c.id for c in first.comments] == [comments[3].id, comments[2].id]
    assert first.next_cursor is not None

    second = await interaction_service.list_comments(
        post.id, cursor=first.next_cursor, limit=2
    )
    assert [c.id for c in second.comments] == [comments[1].id, comments[0].id]
    assert second.next_cursor is None


async def test_tg859_list_comments_clamps_limit_between_1_and_50(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: list_comments clamps limit < 1 to 1 and limit > 50 to 50."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    for i in range(55):
        await comment_repo.create(
            _make_comment(post.id, text=f"C{i}", created_at=NOW + timedelta(seconds=i))
        )

    low_page = await interaction_service.list_comments(post.id, limit=0)
    assert len(low_page.comments) == 1
    assert low_page.next_cursor is not None

    high_page = await interaction_service.list_comments(post.id, limit=100)
    assert len(high_page.comments) == 50
    assert high_page.next_cursor is not None


async def test_tg859_list_comments_rejects_invalid_cursor(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: list_comments raises INVALID_CURSOR on malformed cursor."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)

    with pytest.raises(ValidationError) as exc:
        await interaction_service.list_comments(post.id, cursor="invalid!!!")

    assert exc.value.code == "INVALID_CURSOR"


@pytest.mark.parametrize("status", [None, *UNAPPROVED_STATUSES])
async def test_tg859_list_comments_on_missing_or_unapproved_post_raises_not_found(
    status: ModerationStatus | None,
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
) -> None:
    """TG-859: listing comments of missing/unapproved post raises POST_NOT_FOUND."""
    if status is None:
        post_id = uuid.uuid7()
    else:
        post = _make_post(status=status)
        await post_repo.create(post)
        post_id = post.id

    with pytest.raises(NotFoundError) as exc:
        await interaction_service.list_comments(post_id)

    assert exc.value.code == POST_NOT_FOUND


# --- PostInteractionService: delete_comment (TG-859) ---


async def test_tg859_delete_comment_allows_author_to_delete_own_comment(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
    limiter: FakeRateLimiter,
) -> None:
    """TG-859: the comment author can delete their comment on an approved post."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    comment = _make_comment(post.id, author=AUTHOR)
    await comment_repo.create(comment)

    await interaction_service.delete_comment(post.id, comment.id, AUTHOR_ID)

    assert comment.id not in comment_repo.comments
    assert limiter.hits == [AUTHOR_ID]


async def test_tg859_delete_comment_forbids_non_author(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: another user cannot delete someone else's comment (COMMENT_FORBIDDEN)."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    comment = _make_comment(post.id, author=AUTHOR)
    await comment_repo.create(comment)

    with pytest.raises(ForbiddenError) as exc:
        await interaction_service.delete_comment(post.id, comment.id, OTHER_USER_ID)

    assert exc.value.code == COMMENT_FORBIDDEN
    assert comment.id in comment_repo.comments


async def test_tg859_delete_comment_raises_not_found_when_missing_or_wrong_post(
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: missing comment or comment of another post raises COMMENT_NOT_FOUND."""
    post = _make_post(status=ModerationStatus.APPROVED)
    other_post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    await post_repo.create(other_post)
    other_comment = _make_comment(other_post.id, author=AUTHOR)
    await comment_repo.create(other_comment)

    with pytest.raises(NotFoundError) as exc_missing:
        await interaction_service.delete_comment(post.id, uuid.uuid7(), AUTHOR_ID)
    assert exc_missing.value.code == COMMENT_NOT_FOUND

    with pytest.raises(NotFoundError) as exc_wrong_post:
        await interaction_service.delete_comment(post.id, other_comment.id, AUTHOR_ID)
    assert exc_wrong_post.value.code == COMMENT_NOT_FOUND
    assert other_comment.id in comment_repo.comments


@pytest.mark.parametrize("status", [None, *UNAPPROVED_STATUSES])
async def test_tg859_delete_comment_on_missing_or_unapproved_post_raises_not_found(
    status: ModerationStatus | None,
    interaction_service: PostInteractionService,
    post_repo: FakePostRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: deleting a comment on missing/unapproved post raises POST_NOT_FOUND."""
    if status is None:
        post_id = uuid.uuid7()
    else:
        post = _make_post(status=status)
        await post_repo.create(post)
        post_id = post.id
    comment = _make_comment(post_id, author=AUTHOR)
    await comment_repo.create(comment)

    with pytest.raises(NotFoundError) as exc:
        await interaction_service.delete_comment(post_id, comment.id, AUTHOR_ID)

    assert exc.value.code == POST_NOT_FOUND
    assert comment.id in comment_repo.comments


async def test_tg859_delete_comment_enforces_rate_limit(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: delete_comment raises RATE_LIMITED when the rate limiter denies."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    comment = _make_comment(post.id, author=AUTHOR)
    await comment_repo.create(comment)
    service = PostInteractionService(
        post_repo, like_repo, comment_repo, FakeRateLimiter(allowed=False)
    )

    with pytest.raises(RateLimitedError) as exc:
        await service.delete_comment(post.id, comment.id, AUTHOR_ID)

    assert exc.value.code == RATE_LIMITED
    assert comment.id in comment_repo.comments


async def test_tg859_delete_comment_fails_open_when_rate_limiter_unavailable(
    post_repo: FakePostRepository,
    like_repo: FakePostLikeRepository,
    comment_repo: FakePostCommentRepository,
) -> None:
    """TG-859: delete_comment fails open when the rate limiter fails."""
    post = _make_post(status=ModerationStatus.APPROVED)
    await post_repo.create(post)
    comment = _make_comment(post.id, author=AUTHOR)
    await comment_repo.create(comment)
    service = PostInteractionService(
        post_repo, like_repo, comment_repo, FakeRateLimiter(fails=True)
    )

    await service.delete_comment(post.id, comment.id, AUTHOR_ID)

    assert comment.id not in comment_repo.comments
