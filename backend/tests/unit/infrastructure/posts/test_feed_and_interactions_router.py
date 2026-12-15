"""Posts feed, likes, and comments HTTP API tests (TG-859).

Services wired with in-memory fakes and the real auth flow.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.posts.photo_vote_service import PhotoVoteService
from app.application.posts.post_interaction_service import PostInteractionService
from app.application.posts.post_service import PostService
from app.application.shared.error_codes import ACCOUNT_SUSPENDED, RATE_LIMITED
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.posts.errors import (
    COMMENT_FORBIDDEN,
    COMMENT_MAX_LENGTH,
    COMMENT_NOT_FOUND,
    COMMENT_TEXT_EMPTY,
    COMMENT_TEXT_TOO_LONG,
    IMAGE_TOO_LARGE,
    POST_IMAGE_MAX_BYTES,
    POST_NOT_FOUND,
    POST_TEXT_EMPTY,
)
from app.domain.posts.models import Post, PostAuthor, PostComment, PostEventTag
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import AccountStatus, User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.posts.dependencies import (
    get_photo_vote_service,
    get_post_interaction_service,
    get_post_service,
)
from app.infrastructure.posts.router import router
from app.infrastructure.users.dependencies import get_user_service
from tests.factories.events import make_event
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.events import FakeEventRepository
from tests.fakes.posts import (
    FakeImageStore,
    FakePhotoVoteRepository,
    FakePostCommentRepository,
    FakePostLikeRepository,
    FakePostRepository,
    FakeRateLimiter,
)
from tests.fakes.users import InMemoryUserRepository

PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
NOW = datetime(2026, 12, 14, 21, 0, tzinfo=UTC)

ME = User.create(google_sub="google-123", email="ana@example.com", display_name="Ana")
OTHER = User.create(
    google_sub="google-999", email="bob@example.com", display_name="Bob"
)
EVENT = make_event(NOW)
UNKNOWN_ID = uuid.UUID("01a1bd9a-ffff-7000-8000-000000000000")


def _post(
    author: User,
    *,
    text: str = "Cel net",
    event_id: uuid.UUID | None = None,
    event: PostEventTag | None = None,
    status: ModerationStatus = ModerationStatus.APPROVED,
    minutes: int = 0,
    likes_count: int = 0,
    liked_by_me: bool = False,
    comments_count: int = 0,
) -> Post:
    created = NOW + timedelta(minutes=minutes)
    return Post(
        id=uuid.uuid7(),
        event_id=event_id,
        event=event,
        author=PostAuthor(id=author.id, name=author.display_name),
        text=text,
        created_at=created,
        updated_at=created,
        moderation_status=status,
        likes_count=likes_count,
        liked_by_me=liked_by_me,
        comments_count=comments_count,
    )


def _comment(
    post_id: uuid.UUID,
    author: User,
    *,
    text: str = "Molt bona foto!",
    minutes: int = 0,
) -> PostComment:
    return PostComment.create(
        post_id=post_id,
        author=PostAuthor(id=author.id, name=author.display_name),
        text=text,
        now=NOW + timedelta(minutes=minutes),
    )


async def _client(
    posts: FakePostRepository,
    *,
    likes: FakePostLikeRepository | None = None,
    comments: FakePostCommentRepository | None = None,
    limiter: FakeRateLimiter | None = None,
    images: FakeImageStore | None = None,
    me: User = ME,
) -> AsyncIterator[tuple[AsyncClient, dict[str, str]]]:
    auth = AuthService(
        FakeGoogleTokenVerifier(IDENTITY),
        FakeTokenCodec(),
        InMemorySessionStore(),
        FakeAccountGateway(),
        DURATIONS,
    )
    app = FastAPI()
    app.include_router(router, prefix="/api")
    register_error_handlers(app)
    effective_limiter = limiter or FakeRateLimiter()
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(me, OTHER)
    )
    app.dependency_overrides[get_post_service] = lambda: PostService(
        posts,
        FakeEventRepository([EVENT]),
        effective_limiter,
        images or FakeImageStore(),
    )
    app.dependency_overrides[get_photo_vote_service] = lambda: PhotoVoteService(
        posts,
        FakeEventRepository([EVENT]),
        FakePhotoVoteRepository(posts),
    )
    app.dependency_overrides[get_post_interaction_service] = lambda: (
        PostInteractionService(
            posts,
            likes or FakePostLikeRepository(),
            comments or FakePostCommentRepository(),
            effective_limiter,
        )
    )
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


# --- Sessió obligatòria (TG-859) ---


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", "/api/posts"),
        ("GET", "/api/posts"),
        ("POST", f"/api/posts/{UNKNOWN_ID}/like"),
        ("DELETE", f"/api/posts/{UNKNOWN_ID}/like"),
        ("POST", f"/api/posts/{UNKNOWN_ID}/comments"),
        ("GET", f"/api/posts/{UNKNOWN_ID}/comments"),
        ("DELETE", f"/api/posts/{UNKNOWN_ID}/comments/{UNKNOWN_ID}"),
    ],
)
async def test_tg859_endpoints_require_session(method: str, path: str) -> None:
    """TG-859: every new feed/like/comment endpoint rejects missing session (401)."""
    async for http, _ in _client(FakePostRepository()):
        res = await http.request(method, path)
        _assert_problem(res, 401, INVALID_SESSION)


# --- POST /api/posts (TG-859) ---


async def test_tg859_post_feed_json_without_event_creates_post() -> None:
    """TG-859: POST /api/posts accepts JSON without event_id and returns new fields."""
    posts = FakePostRepository()
    async for http, headers in _client(posts):
        res = await http.post(
            "/api/posts",
            headers=headers,
            json={"text": "  Nit clara al Montsec  "},
        )
        assert res.status_code == 201
        body = res.json()
        assert body["text"] == "Nit clara al Montsec"
        assert body["event"] is None
        assert body["likes_count"] == 0
        assert body["liked_by_me"] is False
        assert body["comments_count"] == 0
        assert body["moderation_status"] == "pending"


async def test_tg859_post_feed_json_with_event_id_and_client_id_is_idempotent() -> None:
    """TG-859: POST /api/posts supports optional event_id and idempotent client_id."""
    posts = FakePostRepository()
    client_id = str(uuid.uuid7())
    async for http, headers in _client(posts):
        r1 = await http.post(
            "/api/posts",
            headers=headers,
            json={
                "text": "Perseides!",
                "event_id": str(EVENT.id),
                "client_id": client_id,
            },
        )
        r2 = await http.post(
            "/api/posts",
            headers=headers,
            json={
                "text": "Reenviament",
                "event_id": str(EVENT.id),
                "client_id": client_id,
            },
        )
        assert r1.status_code == 201
        assert r2.status_code == 201
        assert r2.json()["id"] == r1.json()["id"]
        assert len(posts.posts) == 1


async def test_tg859_post_feed_multipart_with_image_and_optional_event() -> None:
    """TG-859: POST /api/posts supports multipart/form-data with image upload."""
    posts = FakePostRepository()
    images = FakeImageStore()
    async for http, headers in _client(posts, images=images):
        res = await http.post(
            "/api/posts",
            headers=headers,
            data={"text": "Lluna plena", "event_id": str(EVENT.id)},
            files={"image": ("lluna.jpg", b"\xff\xd8\xff\xe0jpeg", "image/jpeg")},
        )
        assert res.status_code == 201
        body = res.json()
        assert body["text"] == "Lluna plena"
        assert body["image_url"] is not None
        assert body["image_url"].startswith("/media/posts/")


async def test_tg859_post_feed_error_paths() -> None:
    """TG-859: POST /api/posts returns RFC 9457 for extra fields, 404, 422, 413."""
    posts = FakePostRepository()
    async for http, headers in _client(posts):
        extra = await http.post(
            "/api/posts",
            headers=headers,
            json={"text": "Hola", "unexpected": True},
        )
        _assert_problem(extra, 422, "VALIDATION_ERROR")

        missing_event = await http.post(
            "/api/posts",
            headers=headers,
            json={"text": "Hola", "event_id": str(UNKNOWN_ID)},
        )
        _assert_problem(missing_event, 404, "EVENT_NOT_FOUND")

        empty_text = await http.post(
            "/api/posts",
            headers=headers,
            json={"text": "   "},
        )
        _assert_problem(empty_text, 422, POST_TEXT_EMPTY)

        oversized = await http.post(
            "/api/posts",
            headers=headers,
            data={"text": "Foto gegant"},
            files={
                "image": (
                    "big.jpg",
                    b"x" * (POST_IMAGE_MAX_BYTES + 1),
                    "image/jpeg",
                )
            },
        )
        _assert_problem(oversized, 413, IMAGE_TOO_LARGE)


async def test_tg859_create_post_returns_429_when_rate_limited() -> None:
    """TG-859: POST /api/posts returns 429 RATE_LIMITED (RFC 9457) when denied."""
    posts = FakePostRepository()
    async for http, headers in _client(posts, limiter=FakeRateLimiter(allowed=False)):
        res = await http.post(
            "/api/posts",
            headers=headers,
            json={"text": "Massa publicacions"},
        )
        _assert_problem(res, 429, RATE_LIMITED)
    assert posts.posts == {}


# --- GET /api/posts (TG-859) ---


async def test_tg859_get_feed_returns_paginated_items_with_event_and_counters() -> None:
    """TG-859: GET /api/posts paginates feed items with event tag and counters."""
    tag = PostEventTag(id=EVENT.id, title=EVENT.title)
    p1 = _post(
        OTHER,
        text="Sense esdeveniment",
        event_id=None,
        event=None,
        status=ModerationStatus.APPROVED,
        minutes=0,
        likes_count=3,
        liked_by_me=True,
        comments_count=2,
    )
    p2 = _post(
        OTHER,
        text="Amb esdeveniment",
        event_id=EVENT.id,
        event=tag,
        status=ModerationStatus.APPROVED,
        minutes=1,
        likes_count=1,
        liked_by_me=False,
        comments_count=0,
    )
    p3_own_pending = _post(
        ME,
        text="Pendent meva",
        event_id=None,
        status=ModerationStatus.PENDING,
        minutes=2,
    )
    p4_other_pending = _post(
        OTHER,
        text="Pendent d'un altre",
        event_id=None,
        status=ModerationStatus.PENDING,
        minutes=3,
    )
    posts = FakePostRepository([p1, p2, p3_own_pending, p4_other_pending])

    async for http, headers in _client(posts):
        r1 = await http.get("/api/posts", headers=headers, params={"limit": 2})
        assert r1.status_code == 200
        b1 = r1.json()
        assert [item["id"] for item in b1["items"]] == [
            str(p3_own_pending.id),
            str(p2.id),
        ]
        assert b1["items"][0]["moderation_status"] == "pending"
        assert b1["items"][0]["event"] is None
        assert b1["items"][1]["moderation_status"] == "approved"
        assert b1["items"][1]["event"] == {"id": str(EVENT.id), "title": EVENT.title}
        assert b1["items"][1]["likes_count"] == 1
        assert b1["items"][1]["liked_by_me"] is False
        assert b1["items"][1]["comments_count"] == 0
        assert b1["next_cursor"] is not None

        r2 = await http.get(
            "/api/posts",
            headers=headers,
            params={"limit": 2, "cursor": b1["next_cursor"]},
        )
        assert r2.status_code == 200
        b2 = r2.json()
        assert [item["id"] for item in b2["items"]] == [str(p1.id)]
        assert b2["items"][0]["likes_count"] == 3
        assert b2["items"][0]["liked_by_me"] is True
        assert b2["items"][0]["comments_count"] == 2
        assert b2["next_cursor"] is None


async def test_tg859_get_feed_rejects_invalid_cursor() -> None:
    """TG-859: GET /api/posts returns 422 INVALID_CURSOR for bad cursors."""
    async for http, headers in _client(FakePostRepository()):
        res = await http.get(
            "/api/posts", headers=headers, params={"cursor": "bad-cursor"}
        )
        _assert_problem(res, 422, "INVALID_CURSOR")


# --- POST & DELETE /api/posts/{post_id}/like (TG-859) ---


async def test_tg859_like_and_unlike_endpoints_are_idempotent() -> None:
    """TG-859: POST/DELETE /api/posts/{id}/like return updated counts idempotently."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    posts = FakePostRepository([approved])
    likes = FakePostLikeRepository()

    async for http, headers in _client(posts, likes=likes):
        r1 = await http.post(f"/api/posts/{approved.id}/like", headers=headers)
        assert r1.status_code == 200
        assert r1.json() == {"likes_count": 1, "liked_by_me": True}

        r2 = await http.post(f"/api/posts/{approved.id}/like", headers=headers)
        assert r2.status_code == 200
        assert r2.json() == {"likes_count": 1, "liked_by_me": True}

        r3 = await http.delete(f"/api/posts/{approved.id}/like", headers=headers)
        assert r3.status_code == 200
        assert r3.json() == {"likes_count": 0, "liked_by_me": False}

        r4 = await http.delete(f"/api/posts/{approved.id}/like", headers=headers)
        assert r4.status_code == 200
        assert r4.json() == {"likes_count": 0, "liked_by_me": False}


async def test_tg859_like_and_unlike_return_404_for_missing_or_unapproved_post() -> (
    None
):
    """TG-859: liking/unliking a missing or pending post returns 404 POST_NOT_FOUND."""
    pending = _post(ME, status=ModerationStatus.PENDING)
    posts = FakePostRepository([pending])

    async for http, headers in _client(posts):
        for target_id in (UNKNOWN_ID, pending.id):
            res_like = await http.post(f"/api/posts/{target_id}/like", headers=headers)
            _assert_problem(res_like, 404, POST_NOT_FOUND)

            res_unlike = await http.delete(
                f"/api/posts/{target_id}/like", headers=headers
            )
            _assert_problem(res_unlike, 404, POST_NOT_FOUND)


async def test_tg859_like_and_unlike_enforce_rate_limit() -> None:
    """TG-859: POST/DELETE /api/posts/{id}/like return 429 RATE_LIMITED when denied."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    posts = FakePostRepository([approved])

    async for http, headers in _client(posts, limiter=FakeRateLimiter(allowed=False)):
        res_like = await http.post(f"/api/posts/{approved.id}/like", headers=headers)
        _assert_problem(res_like, 429, RATE_LIMITED)

        res_unlike = await http.delete(
            f"/api/posts/{approved.id}/like", headers=headers
        )
        _assert_problem(res_unlike, 429, RATE_LIMITED)


# --- POST /api/posts/{post_id}/comments (TG-859) ---


async def test_tg859_create_comment_returns_201_with_author_and_text() -> None:
    """TG-859: POST /api/posts/{id}/comments creates a comment on an approved post."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    posts = FakePostRepository([approved])
    comments = FakePostCommentRepository()

    async for http, headers in _client(posts, comments=comments):
        res = await http.post(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            json={"text": "  Brutal la foto!  "},
        )
        assert res.status_code == 201
        body = res.json()
        assert body["post_id"] == str(approved.id)
        assert body["author"] == {"id": str(ME.id), "name": ME.display_name}
        assert body["text"] == "Brutal la foto!"
        assert "id" in body and "created_at" in body


async def test_tg859_create_comment_error_paths() -> None:
    """TG-859: POST /api/posts/{id}/comments returns RFC 9457 for 404, 422, 429."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    pending = _post(ME, status=ModerationStatus.PENDING)
    posts = FakePostRepository([approved, pending])

    async for http, headers in _client(posts):
        extra = await http.post(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            json={"text": "Hola", "extra_field": 1},
        )
        _assert_problem(extra, 422, "VALIDATION_ERROR")

        empty = await http.post(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            json={"text": "   "},
        )
        _assert_problem(empty, 422, COMMENT_TEXT_EMPTY)

        too_long = await http.post(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            json={"text": "a" * (COMMENT_MAX_LENGTH + 1)},
        )
        _assert_problem(too_long, 422, COMMENT_TEXT_TOO_LONG)

        for target_id in (UNKNOWN_ID, pending.id):
            not_found = await http.post(
                f"/api/posts/{target_id}/comments",
                headers=headers,
                json={"text": "Hola"},
            )
            _assert_problem(not_found, 404, POST_NOT_FOUND)

    async for http, headers in _client(posts, limiter=FakeRateLimiter(allowed=False)):
        limited = await http.post(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            json={"text": "Hola"},
        )
        _assert_problem(limited, 429, RATE_LIMITED)


# --- GET /api/posts/{post_id}/comments (TG-859) ---


async def test_tg859_list_comments_paginates_and_handles_errors() -> None:
    """TG-859: GET /api/posts/{id}/comments paginates and validates cursor/post."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    pending = _post(ME, status=ModerationStatus.PENDING)
    posts = FakePostRepository([approved, pending])
    c1 = _comment(approved.id, OTHER, text="Primer", minutes=0)
    c2 = _comment(approved.id, ME, text="Segon", minutes=1)
    c3 = _comment(approved.id, OTHER, text="Tercer", minutes=2)
    comments = FakePostCommentRepository([c1, c2, c3])

    async for http, headers in _client(posts, comments=comments):
        r1 = await http.get(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            params={"limit": 2},
        )
        assert r1.status_code == 200
        b1 = r1.json()
        assert [item["id"] for item in b1["items"]] == [str(c3.id), str(c2.id)]
        assert b1["next_cursor"] is not None

        r2 = await http.get(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            params={"limit": 2, "cursor": b1["next_cursor"]},
        )
        assert r2.status_code == 200
        b2 = r2.json()
        assert [item["id"] for item in b2["items"]] == [str(c1.id)]
        assert b2["next_cursor"] is None

        bad_cursor = await http.get(
            f"/api/posts/{approved.id}/comments",
            headers=headers,
            params={"cursor": "invalid"},
        )
        _assert_problem(bad_cursor, 422, "INVALID_CURSOR")

        for target_id in (UNKNOWN_ID, pending.id):
            not_found = await http.get(
                f"/api/posts/{target_id}/comments", headers=headers
            )
            _assert_problem(not_found, 404, POST_NOT_FOUND)


async def test_tg859_list_comments_rejects_suspended_account() -> None:
    """TG-859: GET /api/posts/{id}/comments rejects a suspended account (403)."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    posts = FakePostRepository([approved])
    suspended = ME.model_copy(update={"status": AccountStatus.SUSPENDED})

    async for http, headers in _client(posts, me=suspended):
        res = await http.get(f"/api/posts/{approved.id}/comments", headers=headers)
        _assert_problem(res, 403, ACCOUNT_SUSPENDED)


# --- DELETE /api/posts/{post_id}/comments/{comment_id} (TG-859) ---


async def test_tg859_delete_comment_author_succeeds_and_errors_return_problem() -> None:
    """TG-859: DELETE comment allows author (204) and enforces 403/404/429."""
    approved = _post(OTHER, status=ModerationStatus.APPROVED)
    pending = _post(ME, status=ModerationStatus.PENDING)
    posts = FakePostRepository([approved, pending])
    own_comment = _comment(approved.id, ME, text="El meu comentari")
    other_comment = _comment(approved.id, OTHER, text="Comentari aliè")
    comments = FakePostCommentRepository([own_comment, other_comment])

    async for http, headers in _client(posts, comments=comments):
        forbidden = await http.delete(
            f"/api/posts/{approved.id}/comments/{other_comment.id}", headers=headers
        )
        _assert_problem(forbidden, 403, COMMENT_FORBIDDEN)

        missing_comment = await http.delete(
            f"/api/posts/{approved.id}/comments/{UNKNOWN_ID}", headers=headers
        )
        _assert_problem(missing_comment, 404, COMMENT_NOT_FOUND)

        unapproved_post = await http.delete(
            f"/api/posts/{pending.id}/comments/{own_comment.id}", headers=headers
        )
        _assert_problem(unapproved_post, 404, POST_NOT_FOUND)

        ok = await http.delete(
            f"/api/posts/{approved.id}/comments/{own_comment.id}", headers=headers
        )
        assert ok.status_code == 204
        assert ok.content == b""
        assert own_comment.id not in comments.comments

    another_own = _comment(approved.id, ME, text="Rate limited")
    await comments.create(another_own)
    async for http, headers in _client(
        posts, comments=comments, limiter=FakeRateLimiter(allowed=False)
    ):
        limited = await http.delete(
            f"/api/posts/{approved.id}/comments/{another_own.id}", headers=headers
        )
        _assert_problem(limited, 429, RATE_LIMITED)
