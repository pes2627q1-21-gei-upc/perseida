"""24-hour stories API: POST/GET /api/events/{id}/stories, DELETE /api/stories/{id}.

TG-68 (task TG-841), criteris 1, 2, 4, 5, 7, 8 i 12. The story service is wired
with the in-memory fakes of its ports and a fixed clock; the auth flow is the real
one over fakes.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.shared.error_codes import FORBIDDEN, RATE_LIMITED
from app.application.stories.story_service import StoryService
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE, INVALID_IMAGE
from app.domain.shared.moderation import ModerationStatus
from app.domain.stories.errors import STORY_LIFETIME, STORY_NOT_FOUND
from app.domain.stories.models import EventStory, StoryAuthor
from app.domain.users.models import User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.stories.dependencies import get_story_service
from app.infrastructure.stories.router import router
from app.infrastructure.users.dependencies import get_user_service
from app.main import create_app
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.stories import (
    FakeEventLookup,
    FakeStoryImageStore,
    FakeStoryRateLimiter,
    FakeStoryRepository,
)
from tests.fakes.users import InMemoryUserRepository

PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
NOW = datetime(2026, 12, 13, 22, 0, tzinfo=UTC)

ME = User.create(google_sub="google-123", email="ana@example.com", display_name="Ana")
OTHER = User.create(
    google_sub="google-999", email="bob@example.com", display_name="Bob"
)
# Same Google account as ME, but Google gave no name.
NAMELESS = User.create(
    google_sub="google-123", email="ana@example.com", display_name=None
)
# Fixed ids: the parametrize ids must not change between imports (xdist).
EVENT_ID = uuid.UUID("01a1bd9a-0000-7000-8000-000000000068")
UNKNOWN_ID = uuid.UUID("01a1bd9a-ffff-7000-8000-000000000000")
STORIES_OF_EVENT = f"/api/events/{EVENT_ID}/stories"
PHOTO = b"jpeg bytes"
RESPONSE_FIELDS = {"id", "image_url", "author", "created_at", "expires_at", "status"}


class Ports:
    """The fakes behind one story service, so a test can look at each of them."""

    def __init__(
        self,
        stories: list[EventStory] | None = None,
        *,
        limiter: FakeStoryRateLimiter | None = None,
        images: FakeStoryImageStore | None = None,
    ) -> None:
        self.repo = FakeStoryRepository(stories)
        self.events = FakeEventLookup({EVENT_ID})
        self.limiter = limiter or FakeStoryRateLimiter()
        self.images = images or FakeStoryImageStore()

    def service(self) -> StoryService:
        return StoryService(
            self.repo, self.events, self.limiter, self.images, now=lambda: NOW
        )


def _story(
    author: User,
    *,
    hours_ago: float = 0,
    status: ModerationStatus = ModerationStatus.PENDING,
) -> EventStory:
    story = EventStory.create(
        event_id=EVENT_ID,
        author=StoryAuthor(id=author.id, name=author.display_name),
        image_path=f"stories/{uuid.uuid7()}.jpg",
        now=NOW - timedelta(hours=hours_ago),
    )
    return story.model_copy(update={"status": status})


async def _client(
    ports: Ports, me: User = ME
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
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(me, OTHER)
    )
    app.dependency_overrides[get_story_service] = ports.service
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


def _image(data: bytes = PHOTO) -> dict[str, tuple[str, bytes, str]]:
    return {"image": ("lluna.jpg", data, "image/jpeg")}


# --- 401: criteri 12 (tots els endpoints requereixen sessió) ------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", STORIES_OF_EVENT),
        ("GET", STORIES_OF_EVENT),
        ("DELETE", f"/api/stories/{UNKNOWN_ID}"),
    ],
    ids=["create", "list", "delete"],
)
@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_tg841_story_endpoints_without_a_valid_session_are_401(
    method: str, path: str, headers: dict[str, str]
) -> None:
    ports = Ports()
    async for client, _ in _client(ports):
        files = _image() if method == "POST" else None
        response = await client.request(method, path, files=files, headers=headers)

    _assert_problem(response, 401, INVALID_SESSION)
    assert ports.repo.stories == {}
    assert ports.images.saved == []


# --- POST: criteris 1, 2, 5 i 7 ----------------------------------------------------


async def test_tg841_create_story_returns_201_with_the_story_of_the_session_user() -> (
    None
):
    ports = Ports()
    async for client, auth in _client(ports):
        response = await client.post(STORIES_OF_EVENT, files=_image(), headers=auth)

    assert response.status_code == 201, response.text
    body = response.json()
    assert set(body) == RESPONSE_FIELDS
    [path] = ports.images.saved
    assert ports.images.files[path] == PHOTO
    assert body["image_url"] == f"/media/{path}"
    assert body["image_url"].startswith("/media/stories/")
    assert body["author"] == {"id": str(ME.id), "name": "Ana"}
    assert body["created_at"] == "2026-12-13T22:00:00Z"
    assert body["expires_at"] == "2026-12-14T22:00:00Z"
    assert body["status"] == "pending"
    [stored] = ports.repo.stories.values()
    assert str(stored.id) == body["id"]
    assert stored.event_id == EVENT_ID
    assert stored.author == StoryAuthor(id=ME.id, name="Ana")
    assert stored.expires_at - stored.created_at == STORY_LIFETIME


async def test_tg841_an_author_without_a_name_is_null_and_never_the_email() -> None:
    # Dades personals: el correu no surt mai a la comunitat.
    ports = Ports()
    async for client, auth in _client(ports, me=NAMELESS):
        response = await client.post(STORIES_OF_EVENT, files=_image(), headers=auth)

    assert response.status_code == 201, response.text
    assert response.json()["author"] == {"id": str(NAMELESS.id), "name": None}
    assert NAMELESS.email not in response.text


async def test_tg841_create_story_on_an_unknown_event_is_404() -> None:
    ports = Ports()
    async for client, auth in _client(ports):
        response = await client.post(
            f"/api/events/{UNKNOWN_ID}/stories", files=_image(), headers=auth
        )

    _assert_problem(response, 404, "EVENT_NOT_FOUND")
    assert ports.repo.stories == {}
    assert ports.images.saved == []


async def test_tg841_an_image_of_exactly_5_mb_is_accepted() -> None:
    ports = Ports()
    data = b"x" * IMAGE_MAX_BYTES
    async for client, auth in _client(ports):
        response = await client.post(STORIES_OF_EVENT, files=_image(data), headers=auth)

    assert response.status_code == 201, response.text
    [path] = ports.images.saved
    assert ports.images.files[path] == data


async def test_tg841_an_image_one_byte_over_5_mb_is_413_and_nothing_is_done() -> None:
    ports = Ports()
    async for client, auth in _client(ports):
        response = await client.post(
            STORIES_OF_EVENT, files=_image(b"x" * (IMAGE_MAX_BYTES + 1)), headers=auth
        )

    _assert_problem(response, 413, IMAGE_TOO_LARGE)
    assert ports.repo.stories == {}
    assert ports.images.saved == []
    assert ports.limiter.hits == []
    assert ports.events.calls == []


async def test_tg841_a_much_larger_image_is_also_413() -> None:
    ports = Ports()
    async for client, auth in _client(ports):
        response = await client.post(
            STORIES_OF_EVENT, files=_image(b"x" * (3 * IMAGE_MAX_BYTES)), headers=auth
        )

    _assert_problem(response, 413, IMAGE_TOO_LARGE)
    assert ports.images.saved == []


async def test_tg841_a_file_that_is_not_an_image_is_422() -> None:
    ports = Ports(images=FakeStoryImageStore(invalid=True))
    async for client, auth in _client(ports):
        response = await client.post(
            STORIES_OF_EVENT,
            files={"image": ("notes.txt", b"hola", "text/plain")},
            headers=auth,
        )

    _assert_problem(response, 422, INVALID_IMAGE)
    assert ports.repo.stories == {}


async def test_tg841_create_story_over_the_rate_limit_is_429() -> None:
    ports = Ports(limiter=FakeStoryRateLimiter(allowed=False))
    async for client, auth in _client(ports):
        response = await client.post(STORIES_OF_EVENT, files=_image(), headers=auth)

    _assert_problem(response, 429, RATE_LIMITED)
    assert ports.limiter.hits == [ME.id]
    assert ports.repo.stories == {}
    assert ports.images.saved == []


@pytest.mark.parametrize(
    ("fields", "field"),
    [
        pytest.param({"image": (None, "not a file")}, "image", id="image-is-text"),
        # Like posts: a part with another name is refused, never dropped in silence.
        pytest.param(
            {**_image(), "text": (None, "Hola")}, "text", id="extra-text-part"
        ),
        # A misnamed photo is not lost with a 201.
        pytest.param(
            {"photo": ("a.jpg", PHOTO, "image/jpeg")}, "photo", id="misnamed-file"
        ),
    ],
)
async def test_tg841_a_malformed_multipart_form_is_422(
    fields: dict[str, Any], field: str
) -> None:
    ports = Ports()
    async for client, auth in _client(ports):
        response = await client.post(STORIES_OF_EVENT, files=fields, headers=auth)

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert [error["field"] for error in response.json()["errors"]] == [field]
    assert ports.repo.stories == {}
    assert ports.images.saved == []


async def test_tg841_a_multipart_form_without_any_part_is_422_for_the_image() -> None:
    ports = Ports()
    async for client, auth in _client(ports):
        response = await client.post(
            STORIES_OF_EVENT,
            content=b"--boundary--\r\n",
            headers={
                **auth,
                "Content-Type": "multipart/form-data; boundary=boundary",
            },
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert [error["field"] for error in response.json()["errors"]] == ["image"]
    assert ports.images.saved == []


_BOUNDARY = "tg841boundary"
_TEXT_IMAGE_PART = (
    f"--{_BOUNDARY}\r\n"
    'Content-Disposition: form-data; name="image"\r\n'
    "\r\n"
    "not a file\r\n"
).encode()
_FILE_IMAGE_PART = (
    (
        f"--{_BOUNDARY}\r\n"
        'Content-Disposition: form-data; name="image"; filename="lluna.jpg"\r\n'
        "Content-Type: image/jpeg\r\n"
        "\r\n"
    ).encode()
    + PHOTO
    + b"\r\n"
)


@pytest.mark.parametrize(
    "parts",
    [
        # Built by hand: httpx always puts the text fields before the files.
        pytest.param([_TEXT_IMAGE_PART, _FILE_IMAGE_PART], id="text-then-file"),
        pytest.param([_FILE_IMAGE_PART, _TEXT_IMAGE_PART], id="file-then-text"),
    ],
)
async def test_tg841_an_image_part_sent_twice_is_422_like_posts(
    parts: list[bytes],
) -> None:
    # Like posts (posts/router.py, _read_new_post): the same part twice is refused,
    # whatever the order, instead of keeping one of them in silence.
    ports = Ports()
    body = b"".join(parts) + f"--{_BOUNDARY}--\r\n".encode()
    async for client, auth in _client(ports):
        response = await client.post(
            STORIES_OF_EVENT,
            content=body,
            headers={
                **auth,
                "Content-Type": f"multipart/form-data; boundary={_BOUNDARY}",
            },
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert response.json()["errors"] == [
        {"field": "image", "message": "Part must appear only once", "type": "too_long"}
    ]
    assert ports.repo.stories == {}
    assert ports.images.saved == []
    assert ports.limiter.hits == []
    assert ports.events.calls == []


# --- GET: criteris 2, 4 i 7 --------------------------------------------------------


async def test_tg841_list_stories_is_an_object_with_the_visible_ones_newest_first() -> (
    None
):
    oldest_approved = _story(OTHER, hours_ago=3, status=ModerationStatus.APPROVED)
    own_pending = _story(ME, hours_ago=2)
    newest_approved = _story(OTHER, hours_ago=1, status=ModerationStatus.APPROVED)
    others_pending = _story(OTHER, hours_ago=0.5)
    expired = _story(OTHER, hours_ago=25, status=ModerationStatus.APPROVED)
    ports = Ports(
        [oldest_approved, own_pending, newest_approved, others_pending, expired]
    )
    async for client, auth in _client(ports):
        response = await client.get(STORIES_OF_EVENT, headers=auth)

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"stories"}
    assert [s["id"] for s in body["stories"]] == [
        str(newest_approved.id),
        str(own_pending.id),
        str(oldest_approved.id),
    ]
    assert ports.repo.list_visible_calls == [(EVENT_ID, ME.id, NOW)]


async def test_tg841_list_stories_returns_the_contract_fields() -> None:
    story = _story(OTHER, status=ModerationStatus.APPROVED)
    async for client, auth in _client(Ports([story])):
        response = await client.get(STORIES_OF_EVENT, headers=auth)

    assert response.json() == {
        "stories": [
            {
                "id": str(story.id),
                "image_url": f"/media/{story.image_path}",
                "author": {"id": str(OTHER.id), "name": "Bob"},
                "created_at": "2026-12-13T22:00:00Z",
                "expires_at": "2026-12-14T22:00:00Z",
                "status": "approved",
            }
        ]
    }


async def test_tg841_list_stories_of_an_event_without_stories_is_empty() -> None:
    async for client, auth in _client(Ports()):
        response = await client.get(STORIES_OF_EVENT, headers=auth)

    assert response.status_code == 200
    assert response.json() == {"stories": []}


async def test_tg841_list_stories_of_an_unknown_event_is_404() -> None:
    async for client, auth in _client(Ports()):
        response = await client.get(f"/api/events/{UNKNOWN_ID}/stories", headers=auth)

    _assert_problem(response, 404, "EVENT_NOT_FOUND")


# --- DELETE: criteri 8 -------------------------------------------------------------


async def test_tg841_delete_own_story_is_204_and_removes_its_image() -> None:
    story = _story(ME)
    ports = Ports([story])
    async for client, auth in _client(ports):
        response = await client.delete(f"/api/stories/{story.id}", headers=auth)

    assert response.status_code == 204
    assert response.content == b""
    assert ports.repo.stories == {}
    assert ports.images.deleted == [story.image_path]


async def test_tg841_delete_a_story_of_another_user_is_403() -> None:
    story = _story(OTHER, status=ModerationStatus.APPROVED)
    ports = Ports([story])
    async for client, auth in _client(ports):
        response = await client.delete(f"/api/stories/{story.id}", headers=auth)

    _assert_problem(response, 403, FORBIDDEN)
    assert ports.repo.stories == {story.id: story}
    assert ports.images.deleted == []


async def test_tg841_delete_an_unknown_story_is_404() -> None:
    async for client, auth in _client(Ports()):
        response = await client.delete(f"/api/stories/{UNKNOWN_ID}", headers=auth)

    _assert_problem(response, 404, STORY_NOT_FOUND)


async def test_tg841_delete_an_expired_story_is_404() -> None:
    story = _story(ME, hours_ago=24)
    ports = Ports([story])
    async for client, auth in _client(ports):
        response = await client.delete(f"/api/stories/{story.id}", headers=auth)

    _assert_problem(response, 404, STORY_NOT_FOUND)
    assert ports.images.deleted == []


async def test_tg841_delete_with_an_invalid_id_is_422() -> None:
    async for client, auth in _client(Ports()):
        response = await client.delete("/api/stories/not-a-uuid", headers=auth)

    _assert_problem(response, 422, "VALIDATION_ERROR")


# --- OpenAPI (ADR-0018): errors documentats com a problem+json ---------------------

_OPERATIONS: dict[tuple[str, str], tuple[int, set[str]]] = {
    ("/api/events/{event_id}/stories", "post"): (
        201,
        {"401", "403", "404", "413", "422", "429", "503"},
    ),
    ("/api/events/{event_id}/stories", "get"): (
        200,
        {"401", "403", "404", "422", "503"},
    ),
    ("/api/stories/{story_id}", "delete"): (
        204,
        {"401", "403", "404", "422", "503"},
    ),
}


@pytest.mark.parametrize(("path", "method"), list(_OPERATIONS))
def test_tg841_every_story_error_is_documented_as_problem_json(
    path: str, method: str
) -> None:
    operation = create_app().openapi()["paths"][path][method]
    success, errors = _OPERATIONS[(path, method)]
    responses = operation["responses"]

    assert operation["tags"] == ["stories"]
    assert str(success) in responses
    assert errors <= set(responses)
    for code, response in responses.items():
        if not code.startswith("2"):
            assert set(response["content"]) == {PROBLEM_JSON}, code


def test_tg841_the_documented_codes_name_each_error() -> None:
    paths = create_app().openapi()["paths"]
    create = paths["/api/events/{event_id}/stories"]["post"]["responses"]
    delete = paths["/api/stories/{story_id}"]["delete"]["responses"]

    assert "EVENT_NOT_FOUND" in create["404"]["description"]
    assert IMAGE_TOO_LARGE in create["413"]["description"]
    assert INVALID_IMAGE in create["422"]["description"]
    assert RATE_LIMITED in create["429"]["description"]
    assert STORY_NOT_FOUND in delete["404"]["description"]
    assert FORBIDDEN in delete["403"]["description"]


def test_tg841_the_400_of_a_form_with_too_many_parts_is_documented_like_posts() -> None:
    # The router refuses a form with too many parts with a 400 (Starlette,
    # max_files/max_fields), so the POST documents it, as the one of posts does.
    paths = create_app().openapi()["paths"]
    create = paths["/api/events/{event_id}/stories"]["post"]["responses"]
    posts = paths["/api/events/{event_id}/posts"]["post"]["responses"]

    assert "400" in create
    assert set(create["400"]["content"]) == {PROBLEM_JSON}
    assert create["400"]["content"] == posts["400"]["content"]


def _resolve(spec: dict[str, Any], schema: dict[str, Any]) -> dict[str, Any]:
    ref = schema.get("$ref")
    if ref is None:
        return schema
    resolved: dict[str, Any] = spec["components"]["schemas"][ref.rsplit("/", 1)[-1]]
    return resolved


def test_tg841_the_create_body_is_a_multipart_form_with_only_the_image() -> None:
    # TG-96: the documented body says what the router validates (schemathesis).
    spec = create_app().openapi()
    body = spec["paths"]["/api/events/{event_id}/stories"]["post"]["requestBody"]
    schema = _resolve(spec, body["content"]["multipart/form-data"]["schema"])

    assert body["required"] is True
    assert set(body["content"]) == {"multipart/form-data"}
    assert schema["required"] == ["image"]
    assert schema["additionalProperties"] is False
    assert set(schema["properties"]) == {"image"}
    assert schema["properties"]["image"]["format"] == "binary"


def test_tg841_the_list_answer_is_documented_as_an_object_with_stories() -> None:
    spec = create_app().openapi()
    ok = spec["paths"]["/api/events/{event_id}/stories"]["get"]["responses"]["200"]
    schema = _resolve(spec, ok["content"]["application/json"]["schema"])

    assert schema["type"] == "object"
    assert set(schema["properties"]) == {"stories"}
    assert schema["properties"]["stories"]["type"] == "array"
