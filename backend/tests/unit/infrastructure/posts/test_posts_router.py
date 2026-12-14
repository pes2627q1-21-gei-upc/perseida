"""Event posts API: POST/GET /api/events/{id}/posts, PATCH/DELETE /api/posts/{id}.

TG-633 (US TG-628); write rate limit TG-645. Services wired with in-memory fakes;
the real auth flow.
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
from app.application.posts.post_service import PostService
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.posts.errors import (
    IMAGE_TOO_LARGE,
    INVALID_IMAGE,
    POST_FORBIDDEN,
    POST_IMAGE_MAX_BYTES,
    POST_NOT_FOUND,
    POST_REJECTED,
    POST_TEXT_EMPTY,
    POST_TEXT_TOO_LONG,
)
from app.domain.posts.models import Post, PostAuthor, PostRevision
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.posts.dependencies import (
    get_photo_vote_service,
    get_post_service,
)
from app.infrastructure.posts.photo_votes_router import router as votes_router
from app.infrastructure.posts.router import router
from app.infrastructure.users.dependencies import get_user_service
from app.main import create_app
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
    FakePostRepository,
    FakeRateLimiter,
)
from tests.fakes.users import InMemoryUserRepository

PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
NOW = datetime(2026, 11, 17, 10, 0, tzinfo=UTC)

ME = User.create(google_sub="google-123", email="ana@example.com", display_name="Ana")
OTHER = User.create(
    google_sub="google-999", email="bob@example.com", display_name="Bob"
)
# Same Google account as ME, but Google gave no name.
NAMELESS = User.create(
    google_sub="google-123", email="ana@example.com", display_name=None
)
EVENT = make_event(NOW)
UNKNOWN_ID = uuid.UUID("01a1bd9a-ffff-7000-8000-000000000000")


def _post(author: User, text: str = "Hola", minutes: int = 0) -> Post:
    return Post.create(
        event_id=EVENT.id,
        author=PostAuthor(id=author.id, name=author.display_name),
        text=text,
        now=NOW + timedelta(minutes=minutes),
    )


async def _client(
    posts: FakePostRepository,
    me: User = ME,
    limiter: FakeRateLimiter | None = None,
    images: FakeImageStore | None = None,
    votes: FakePhotoVoteRepository | None = None,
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
    app.include_router(votes_router, prefix="/api")
    register_error_handlers(app)
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(me, OTHER)
    )
    app.dependency_overrides[get_post_service] = lambda: PostService(
        posts,
        FakeEventRepository([EVENT]),
        limiter or FakeRateLimiter(),
        images or FakeImageStore(),
    )
    app.dependency_overrides[get_photo_vote_service] = lambda: PhotoVoteService(
        posts,
        FakeEventRepository([EVENT]),
        votes or FakePhotoVoteRepository(posts),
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


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("POST", f"/api/events/{EVENT.id}/posts", {"text": "Hola"}),
        ("GET", f"/api/events/{EVENT.id}/posts", None),
        ("PATCH", f"/api/posts/{UNKNOWN_ID}", {"text": "Hola"}),
        ("DELETE", f"/api/posts/{UNKNOWN_ID}", None),
    ],
    # EVENT.id changes on every import: the ids must not depend on it (xdist).
    ids=["create", "list", "patch", "delete"],
)
@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_post_endpoints_without_a_valid_session_are_401(
    method: str, path: str, body: dict[str, str] | None, headers: dict[str, str]
) -> None:
    # TG-628 criteri 5: tots els endpoints requereixen sessio
    repo = FakePostRepository()
    async for client, _ in _client(repo):
        response = await client.request(method, path, json=body, headers=headers)

    _assert_problem(response, 401, INVALID_SESSION)
    assert repo.posts == {}


async def test_create_post_returns_201_with_the_trimmed_post_of_the_session_user() -> (
    None
):
    # TG-628 criteri 1: crea la publicacio de la usuaria autenticada
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts",
            json={"text": "  Es veu Júpiter  "},
            headers=auth,
        )

    assert response.status_code == 201
    body = response.json()
    assert body["text"] == "Es veu Júpiter"
    assert body["author"] == {"id": str(ME.id), "name": "Ana"}
    assert body["edited_at"] is None
    assert set(body) == {
        "id",
        "author",
        "text",
        "created_at",
        "edited_at",
        "image_url",
        "event",
        "likes_count",
        "liked_by_me",
        "comments_count",
        "votes_count",
        "voted_by_me",
        "moderation_status",
        "pending_revision",
    }
    # TG-67: a new post has no votes yet.
    assert (body["votes_count"], body["voted_by_me"]) == (0, False)
    assert [str(p.id) for p in repo.posts.values()] == [body["id"]]


async def test_an_author_without_display_name_has_no_name_and_never_the_email() -> None:
    # Dades personals: el correu no surt mai a la comunitat (l'app posa un nom generic)
    repo = FakePostRepository()
    async for client, auth in _client(repo, me=NAMELESS):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts", json={"text": "Hola"}, headers=auth
        )

    assert response.status_code == 201
    assert response.json()["author"] == {"id": str(NAMELESS.id), "name": None}
    assert NAMELESS.email not in response.text


async def test_create_post_on_an_unknown_event_is_404() -> None:
    # TG-628 criteri 1: esdeveniment inexistent
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            f"/api/events/{UNKNOWN_ID}/posts", json={"text": "Hola"}, headers=auth
        )

    _assert_problem(response, 404, "EVENT_NOT_FOUND")
    assert repo.posts == {}


@pytest.mark.parametrize(
    ("text", "code"),
    [("   ", POST_TEXT_EMPTY), ("a" * 1001, POST_TEXT_TOO_LONG)],
)
async def test_create_post_with_invalid_text_is_422(text: str, code: str) -> None:
    # TG-628 criteri 1: text invalid
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts", json={"text": text}, headers=auth
        )

    _assert_problem(response, 422, code)
    assert repo.posts == {}


@pytest.mark.parametrize("body", [{}, {"text": 3}, {"text": "a", "extra": 1}])
async def test_create_post_with_a_malformed_body_is_422(
    body: dict[str, object],
) -> None:
    # TG-628 criteri 1: cos mal format (RFC 9457)
    async for client, auth in _client(FakePostRepository()):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts", json=body, headers=auth
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")


async def test_list_posts_is_newest_first_and_paginated_by_cursor() -> None:
    # TG-628 criteri 2: ordre invers i paginacio per cursor
    oldest, middle, newest = (_post(ME, f"p{i}", minutes=i) for i in range(3))
    repo = FakePostRepository([oldest, middle, newest])
    async for client, auth in _client(repo):
        first = await client.get(
            f"/api/events/{EVENT.id}/posts", params={"limit": 2}, headers=auth
        )
        cursor = first.json()["next_cursor"]
        second = await client.get(
            f"/api/events/{EVENT.id}/posts",
            params={"limit": 2, "cursor": cursor},
            headers=auth,
        )

    assert first.status_code == 200
    assert [p["text"] for p in first.json()["items"]] == ["p2", "p1"]
    assert cursor is not None
    assert [p["text"] for p in second.json()["items"]] == ["p0"]
    assert second.json()["next_cursor"] is None


async def test_list_posts_returns_the_contract_fields() -> None:
    # TG-628 criteri 2: id, autor (id i nom), text, created_at i edited_at
    # Approved: a post of someone else is read only once approved (TG-81, #711).
    post = _post(OTHER, "Cel net").model_copy(
        update={"moderation_status": ModerationStatus.APPROVED}
    )
    async for client, auth in _client(FakePostRepository([post])):
        response = await client.get(f"/api/events/{EVENT.id}/posts", headers=auth)

    assert response.json()["items"] == [
        {
            "id": str(post.id),
            "author": {"id": str(OTHER.id), "name": "Bob"},
            "text": "Cel net",
            "created_at": "2026-11-17T10:00:00Z",
            "edited_at": None,
            "image_url": None,
            "event": None,
            "likes_count": 0,
            "liked_by_me": False,
            "comments_count": 0,
            "votes_count": 0,
            "voted_by_me": False,
            "moderation_status": "approved",
            "pending_revision": None,
        }
    ]


async def test_tg81_t5_list_posts_shows_the_reader_her_own_and_the_approved_ones() -> (
    None
):
    # TG-81 (#711): the router passes who reads; a post of someone else waiting
    # for the moderator is not listed, an own one is.
    approved = _post(OTHER, "aprovada", minutes=0).model_copy(
        update={"moderation_status": ModerationStatus.APPROVED}
    )
    others_pending = _post(OTHER, "pendent d'un altre", minutes=1)
    others_in_review = _post(OTHER, "en revisio d'un altre", minutes=2).model_copy(
        update={"moderation_status": ModerationStatus.IN_REVIEW}
    )
    mine_pending = _post(ME, "pendent meva", minutes=3)
    repo = FakePostRepository(
        [approved, others_pending, others_in_review, mine_pending]
    )
    async for client, auth in _client(repo):
        response = await client.get(f"/api/events/{EVENT.id}/posts", headers=auth)

    assert response.status_code == 200
    assert [p["text"] for p in response.json()["items"]] == [
        "pendent meva",
        "aprovada",
    ]


async def test_list_posts_of_an_unknown_event_is_404() -> None:
    # TG-628 criteri 2: esdeveniment inexistent
    async for client, auth in _client(FakePostRepository()):
        response = await client.get(f"/api/events/{UNKNOWN_ID}/posts", headers=auth)

    _assert_problem(response, 404, "EVENT_NOT_FOUND")


async def test_list_posts_with_an_invalid_cursor_is_422() -> None:
    # TG-628 criteri 2: cursor opac invalid
    async for client, auth in _client(FakePostRepository()):
        response = await client.get(
            f"/api/events/{EVENT.id}/posts",
            params={"cursor": "not-a-cursor"},
            headers=auth,
        )

    _assert_problem(response, 422, "INVALID_CURSOR")


@pytest.mark.parametrize("limit", [0, 51])
async def test_list_posts_with_a_limit_out_of_range_is_422(limit: int) -> None:
    # TG-628 criteri 2: limit acotat (1-50)
    async for client, auth in _client(FakePostRepository()):
        response = await client.get(
            f"/api/events/{EVENT.id}/posts", params={"limit": limit}, headers=auth
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")


async def test_patch_own_post_updates_its_text() -> None:
    # TG-628 criteri 3: l'autora edita el text; TG-81: una publicació mai aprovada
    # substitueix el text i edited_at només canvia quan s'aprova una edició
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": " Després "}, headers=auth
        )

    assert response.status_code == 200
    assert response.json()["text"] == "Després"
    assert response.json()["edited_at"] is None
    assert repo.posts[post.id].text == "Després"


async def test_patch_a_post_of_another_user_is_403() -> None:
    # TG-628 criteri 3: nomes l'autora
    post = _post(OTHER, "De Bob")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": "Hackejat"}, headers=auth
        )

    _assert_problem(response, 403, POST_FORBIDDEN)
    assert repo.posts[post.id] == post


async def test_patch_an_unknown_post_is_404() -> None:
    # TG-628 criteri 3: no existeix
    async for client, auth in _client(FakePostRepository()):
        response = await client.patch(
            f"/api/posts/{UNKNOWN_ID}", json={"text": "Hola"}, headers=auth
        )

    _assert_problem(response, 404, POST_NOT_FOUND)


async def test_patch_with_invalid_text_is_422() -> None:
    # TG-628 criteri 3: el text editat segueix les mateixes regles
    post = _post(ME)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": " "}, headers=auth
        )

    _assert_problem(response, 422, POST_TEXT_EMPTY)
    assert repo.posts[post.id] == post


async def test_delete_own_post_is_204() -> None:
    # TG-628 criteri 4: l'autora l'esborra
    post = _post(ME)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.delete(f"/api/posts/{post.id}", headers=auth)

    assert response.status_code == 204
    assert response.content == b""
    assert repo.posts == {}


async def test_delete_a_post_of_another_user_is_403() -> None:
    # TG-628 criteri 4: nomes l'autora
    post = _post(OTHER)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.delete(f"/api/posts/{post.id}", headers=auth)

    _assert_problem(response, 403, POST_FORBIDDEN)
    assert post.id in repo.posts


async def test_delete_an_unknown_post_is_404() -> None:
    # TG-628 criteri 4: no existeix
    async for client, auth in _client(FakePostRepository()):
        response = await client.delete(f"/api/posts/{UNKNOWN_ID}", headers=auth)

    _assert_problem(response, 404, POST_NOT_FOUND)


async def test_post_text_is_returned_verbatim_as_json_text() -> None:
    # TG-628 criteri 6: el text es tracta com a text, mai com a HTML (ADR-0024)
    html = '<script>alert(1)</script><a href="javascript:x">x</a>'
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts", json={"text": html}, headers=auth
        )

    assert response.status_code == 201
    assert response.headers["content-type"].startswith("application/json")
    assert response.json()["text"] == html


async def test_tg645_patch_over_the_limit_is_429() -> None:
    # TG-645: superar el límit d'edició dona 429 problem+json RATE_LIMITED
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo, limiter=FakeRateLimiter(allowed=False)):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": "Després"}, headers=auth
        )

    _assert_problem(response, 429, "RATE_LIMITED")
    assert repo.posts[post.id] == post


async def test_tg645_delete_over_the_limit_is_429() -> None:
    # TG-645: superar el límit d'esborrat dona 429 problem+json RATE_LIMITED
    post = _post(ME)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo, limiter=FakeRateLimiter(allowed=False)):
        response = await client.delete(f"/api/posts/{post.id}", headers=auth)

    _assert_problem(response, 429, "RATE_LIMITED")
    assert post.id in repo.posts


@pytest.mark.parametrize("method", ["patch", "delete"])
def test_tg645_the_write_rate_limit_is_documented_under_posts(method: str) -> None:
    responses = create_app().openapi()["paths"]["/api/posts/{post_id}"][method][
        "responses"
    ]

    assert set(responses["429"]["content"]) == {"application/problem+json"}


_POST_OPERATIONS = (
    ("/api/events/{event_id}/posts", "post"),
    ("/api/events/{event_id}/posts", "get"),
    ("/api/posts/{post_id}", "patch"),
    ("/api/posts/{post_id}", "delete"),
)


@pytest.mark.parametrize(("path", "method"), _POST_OPERATIONS)
def test_every_documented_error_is_problem_json(path: str, method: str) -> None:
    responses = create_app().openapi()["paths"][path][method]["responses"]

    assert "422" in responses
    for code, response in responses.items():
        if not code.startswith("2"):
            assert set(response["content"]) == {"application/problem+json"}, code


@pytest.mark.parametrize("method", ["post", "get"])
def test_the_proxy_rate_limit_is_documented_under_events(method: str) -> None:
    path = "/api/events/{event_id}/posts"
    responses = create_app().openapi()["paths"][path][method]["responses"]

    assert "RATE_LIMITED" in responses["429"]["description"]


# --- Imatge de la publicació, multipart (TG-96) ---

PHOTO = b"jpeg bytes"
POSTS_OF_EVENT = f"/api/events/{EVENT.id}/posts"


async def test_tg96_a_post_with_an_image_is_created_from_a_multipart_form() -> None:
    repo, images = FakePostRepository(), FakeImageStore()
    async for client, auth in _client(repo, images=images):
        response = await client.post(
            POSTS_OF_EVENT,
            data={"text": "  Saturn  "},
            files={"image": ("saturn.jpg", PHOTO, "image/jpeg")},
            headers=auth,
        )

    assert response.status_code == 201
    body = response.json()
    [path] = images.files
    assert images.files[path] == PHOTO
    assert body["text"] == "Saturn"
    assert body["image_url"] == f"/media/{path}"


async def test_tg96_a_multipart_form_without_image_creates_a_text_post() -> None:
    images = FakeImageStore()
    async for client, auth in _client(FakePostRepository(), images=images):
        response = await client.post(
            POSTS_OF_EVENT, files={"text": (None, "Núvols")}, headers=auth
        )

    assert response.status_code == 201
    assert response.json()["image_url"] is None
    assert images.files == {}


async def test_tg96_a_json_body_still_creates_a_text_post() -> None:
    # The app versions already installed send JSON.
    async for client, auth in _client(FakePostRepository()):
        response = await client.post(
            POSTS_OF_EVENT, json={"text": "Hola"}, headers=auth
        )

    assert response.status_code == 201
    assert response.json()["image_url"] is None


async def test_tg96_an_image_over_5_mb_is_413() -> None:
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            POSTS_OF_EVENT,
            data={"text": "Saturn"},
            files={
                "image": ("big.jpg", b"x" * (POST_IMAGE_MAX_BYTES + 1), "image/jpeg")
            },
            headers=auth,
        )

    _assert_problem(response, 413, IMAGE_TOO_LARGE)
    assert repo.posts == {}


async def test_tg96_a_file_that_is_not_an_image_is_422() -> None:
    repo = FakePostRepository()
    async for client, auth in _client(repo, images=FakeImageStore(invalid=True)):
        response = await client.post(
            POSTS_OF_EVENT,
            data={"text": "Saturn"},
            files={"image": ("notes.txt", b"hola", "text/plain")},
            headers=auth,
        )

    _assert_problem(response, 422, INVALID_IMAGE)
    assert repo.posts == {}


@pytest.mark.parametrize(
    ("fields", "field"),
    [
        pytest.param({"image": ("a.jpg", PHOTO, "image/jpeg")}, "text", id="no-text"),
        pytest.param(
            {"text": (None, "Saturn"), "image": (None, "not a file")},
            "image",
            id="image-is-text",
        ),
        pytest.param(
            {"text": ("a.txt", b"Saturn", "text/plain")}, "text", id="text-is-file"
        ),
        # Like the JSON body (extra="forbid"): a part with another name is not
        # dropped in silence, or the photo would be lost with a 201.
        pytest.param(
            {"text": (None, "Saturn"), "photo": ("a.jpg", PHOTO, "image/jpeg")},
            "photo",
            id="unknown-part",
        ),
        pytest.param(
            [("text", (None, "Saturn")), ("text", (None, "Júpiter"))],
            "text",
            id="repeated-text",
        ),
    ],
)
async def test_tg96_a_malformed_multipart_form_is_422(
    fields: dict[str, tuple[str | None, bytes | str] | tuple[str, bytes, str]]
    | list[tuple[str, tuple[str | None, str]]],
    field: str,
) -> None:
    async for client, auth in _client(FakePostRepository()):
        response = await client.post(POSTS_OF_EVENT, files=fields, headers=auth)

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert [error["field"] for error in response.json()["errors"]] == [field]


async def test_tg96_the_list_and_the_edit_give_the_url_of_the_image() -> None:
    repo, images = FakePostRepository(), FakeImageStore()
    async for client, auth in _client(repo, images=images):
        created = await client.post(
            POSTS_OF_EVENT,
            data={"text": "Saturn"},
            files={"image": ("s.jpg", PHOTO, "image/jpeg")},
            headers=auth,
        )
        listed = await client.get(POSTS_OF_EVENT, headers=auth)
        edited = await client.patch(
            f"/api/posts/{created.json()['id']}",
            json={"text": "Saturn i anells"},
            headers=auth,
        )

    url = created.json()["image_url"]
    assert [item["image_url"] for item in listed.json()["items"]] == [url]
    assert edited.json()["image_url"] == url


async def test_tg96_deleting_a_post_deletes_its_image() -> None:
    repo, images = FakePostRepository(), FakeImageStore()
    async for client, auth in _client(repo, images=images):
        created = await client.post(
            POSTS_OF_EVENT,
            data={"text": "Saturn"},
            files={"image": ("s.jpg", PHOTO, "image/jpeg")},
            headers=auth,
        )
        deleted = await client.delete(
            f"/api/posts/{created.json()['id']}", headers=auth
        )

    assert deleted.status_code == 204
    assert images.files == {}


async def test_tg66_a_multipart_form_resent_with_its_client_id_creates_one_post() -> (
    None
):
    repo, images = FakePostRepository(), FakeImageStore()
    form = {"text": "Saturn", "client_id": str(uuid.uuid4())}
    async for client, auth in _client(repo, images=images):
        responses = [
            await client.post(
                POSTS_OF_EVENT,
                data=form,
                files={"image": ("saturn.jpg", PHOTO, "image/jpeg")},
                headers=auth,
            )
            for _ in range(2)
        ]

    assert [response.status_code for response in responses] == [201, 201]
    assert responses[0].json() == responses[1].json()
    assert len(repo.posts) == 1
    assert len(images.files) == 1


async def test_tg66_a_multipart_form_with_a_malformed_client_id_is_422() -> None:
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            POSTS_OF_EVENT,
            files={"text": (None, "Saturn"), "client_id": (None, "abc")},
            headers=auth,
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert [error["field"] for error in response.json()["errors"]] == ["client_id"]
    assert repo.posts == {}


# --- TG-81 (#712): the state of a post and, only for its author, its revision ----

# Same Google account as ME (the fake verifier always logs it in) but another user:
# a reader who is not the author of the posts of ME.
READER = User.create(
    google_sub="google-123", email="carla@example.com", display_name="Carla"
)


def _approved(author: User, text: str = "Aprovada", minutes: int = 0) -> Post:
    return _post(author, text, minutes).model_copy(
        update={"moderation_status": ModerationStatus.APPROVED}
    )


def _with_revision(post: Post, text: str, status: ModerationStatus) -> Post:
    return post.model_copy(
        update={"pending_revision": PostRevision(text=text, status=status)}
    )


async def test_tg81_t6_a_new_post_is_pending_without_revision() -> None:
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            POSTS_OF_EVENT, json={"text": "Es veu Júpiter"}, headers=auth
        )

    assert response.status_code == 201
    body = response.json()
    assert body["moderation_status"] == "pending"
    assert "pending_revision" in body
    assert body["pending_revision"] is None


@pytest.mark.parametrize(
    "status", [ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]
)
async def test_tg81_t6_the_list_tells_the_author_the_state_of_her_post(
    status: ModerationStatus,
) -> None:
    post = _post(ME, "Meva").model_copy(update={"moderation_status": status})
    async for client, auth in _client(FakePostRepository([post])):
        response = await client.get(POSTS_OF_EVENT, headers=auth)

    [item] = response.json()["items"]
    assert (item["moderation_status"], item["pending_revision"]) == (
        status.value,
        None,
    )


async def test_tg81_t6_the_list_gives_another_reader_approved_and_no_revision() -> None:
    post = _with_revision(_approved(ME), "Text nou", ModerationStatus.PENDING)
    async for client, auth in _client(FakePostRepository([post]), me=READER):
        response = await client.get(POSTS_OF_EVENT, headers=auth)

    [item] = response.json()["items"]
    assert item["text"] == "Aprovada"
    assert item["moderation_status"] == "approved"
    assert item["pending_revision"] is None
    assert "Text nou" not in response.text


@pytest.mark.parametrize(
    "status", [ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]
)
async def test_tg81_t6_the_list_gives_the_author_the_revision_of_her_approved_post(
    status: ModerationStatus,
) -> None:
    post = _with_revision(_approved(ME), "Text nou", status)
    async for client, auth in _client(FakePostRepository([post])):
        response = await client.get(POSTS_OF_EVENT, headers=auth)

    [item] = response.json()["items"]
    assert item["text"] == "Aprovada"
    assert item["moderation_status"] == "approved"
    assert item["pending_revision"] == {"text": "Text nou", "status": status.value}


async def test_tg81_t6_editing_an_approved_post_answers_its_text_and_revision() -> None:
    post = _approved(ME)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        edited = await client.patch(
            f"/api/posts/{post.id}", json={"text": " Text nou "}, headers=auth
        )
    async for client, auth in _client(repo, me=READER):
        listed = await client.get(POSTS_OF_EVENT, headers=auth)

    assert edited.status_code == 200
    body = edited.json()
    assert body["text"] == "Aprovada"
    assert body["moderation_status"] == "approved"
    assert body["pending_revision"] == {"text": "Text nou", "status": "pending"}
    [item] = listed.json()["items"]
    assert (item["text"], item["moderation_status"]) == ("Aprovada", "approved")
    assert item["pending_revision"] is None


async def test_tg81_t6_editing_a_pending_post_answers_pending_without_revision() -> (
    None
):
    post = _post(ME, "Abans")
    async for client, auth in _client(FakePostRepository([post])):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": "Després"}, headers=auth
        )

    body = response.json()
    assert (body["text"], body["moderation_status"]) == ("Després", "pending")
    assert body["pending_revision"] is None


def test_tg81_t6_the_openapi_post_schema_has_the_state_and_the_revision() -> None:
    components = create_app().openapi()["components"]["schemas"]
    post = components["PostResponse"]

    assert "moderation_status" in post["required"]
    status = post["properties"]["moderation_status"]
    if "$ref" in status:
        status = components[status["$ref"].rsplit("/", 1)[-1]]
    # TG-812 criteri 4: l'autora veu la seva publicacio rebutjada
    assert set(status["enum"]) == {"pending", "in_review", "approved", "rejected"}
    options = post["properties"]["pending_revision"]["anyOf"]
    assert {"type": "null"} in options


async def test_tg812_the_author_sees_her_rejected_revision() -> None:
    # TG-812 criteri 4: the rejected edit stays, rejected, until she edits again;
    # the other readers keep seeing only the approved text.
    post = _with_revision(_approved(ME), "Text nou", ModerationStatus.REJECTED)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        mine = await client.get(POSTS_OF_EVENT, headers=auth)
    async for client, auth in _client(repo, me=READER):
        theirs = await client.get(POSTS_OF_EVENT, headers=auth)

    assert mine.status_code == 200
    [item] = mine.json()["items"]
    assert (item["text"], item["moderation_status"]) == ("Aprovada", "approved")
    assert item["pending_revision"] == {"text": "Text nou", "status": "rejected"}
    assert theirs.status_code == 200
    [other] = theirs.json()["items"]
    assert other["pending_revision"] is None


def test_tg812_the_openapi_revision_status_admits_rejected() -> None:
    components = create_app().openapi()["components"]["schemas"]
    revision = components["PostRevisionResponse"]

    assert set(revision["properties"]["status"]["enum"]) == {
        "pending",
        "in_review",
        "rejected",
    }


async def test_tg812_d_editing_a_rejected_post_is_409() -> None:
    # TG-812: a rejected post cannot be edited; its text stays as it was.
    post = _post(ME, "Rebutjada").model_copy(
        update={"moderation_status": ModerationStatus.REJECTED}
    )
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": "Text nou"}, headers=auth
        )

    _assert_problem(response, 409, POST_REJECTED)
    assert repo.posts[post.id] == post


def test_tg812_d_the_edit_documents_the_409_of_a_rejected_post() -> None:
    paths = create_app().openapi()["paths"]["/api/posts/{post_id}"]
    responses = paths["patch"]["responses"]

    assert set(responses["409"]["content"]) == {PROBLEM_JSON}
    assert f"`{POST_REJECTED}`" in responses["409"]["description"]
    # The delete has its own 409 (the stale write of TG-66), never this one.
    assert POST_REJECTED not in paths["delete"]["responses"]["409"]["description"]
