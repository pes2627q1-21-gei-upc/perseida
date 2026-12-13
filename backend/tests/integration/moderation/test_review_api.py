"""The admin API of the human review (TG-812, task 2/5, criteria 1, 2, 3, 6 and 7).

``GET /api/admin/moderation-reviews`` and ``PATCH .../{review_id}`` for admins and
moderators, over the application with its real lifespan (so the wiring of
``app.main`` is the one under test), PostgreSQL and Redis for real. Only the loop
of the moderation worker is held still.

What a decision sends is read from the Redis channels the sockets listen to. What
the repository writes for each kind, and the delivery of an approved direct
message, are in ``test_review_resolve.py``.
"""

import json
import os
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from redis.asyncio import Redis
from sqlalchemy import text

import app.main as app_main
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.shared.cursor import encode_int_cursor
from app.application.shared.error_codes import INSUFFICIENT_ROLE
from app.domain.auth.models import GoogleIdentity
from app.domain.chat.models import RoomTarget
from app.domain.moderation.errors import INVALID_CURSOR, MODERATION_REVIEW_NOT_FOUND
from app.domain.moderation.models import ModeratedRef
from app.domain.realtime.models import direct_user_channel, room_channel
from app.domain.shared.moderation import MODERATION_REVIEW_CONFLICT
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.moderation.status_notifier import (
    PubSubModerationStatusNotifier,
)
from app.infrastructure.scheduler.dependencies import get_scheduler_settings
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.main import create_app
from tests.fakes.auth import FakeGoogleTokenVerifier
from tests.integration.chat.test_chat_ws import MESSAGE_KEYS, SteppedWorker
from tests.integration.moderation.review_support import (  # noqa: F401
    FLAGGED_AT,
    RESOLVED_AT,
    START,
    TARGETS,
    InReview,
    ctx,
    in_review,
    make_obsolete,
    state,
)
from tests.integration.moderation.test_moderated_content import (  # noqa: F401
    Env,
    _user,
    env,
)
from tests.integration.reports.support import VALIDATION_ERROR, assert_problem
from tests.integration.test_post_repository import (  # noqa: F401
    _migrated,
    _preexisting_data_is_kept,
)

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

QUEUE = "/api/admin/moderation-reviews"
SECRET = "r" * 40
STAFF = ("moderator", "admin")
DECISIONS = ("approve", "reject")
STATUS_AFTER = {"approve": "approved", "reject": "rejected"}
INT64_MAX = 2**63 - 1
SENTINEL = "end-of-what-the-request-sent"
MAX_READS = 20
FROM_START = encode_int_cursor(START.flagged_at, START.id)

SET_ROLE = text("UPDATE users SET role = :role WHERE id = :id")
NO_DISPLAY_NAME = text("UPDATE users SET display_name = NULL WHERE id = :id")
ROOM_EVENT = text(
    "SELECT r.event_id FROM chat_messages m JOIN chat_rooms r ON r.id = m.room_id"
    " WHERE m.id = :id"
)


@dataclass
class Api:
    """The running application and a client of it."""

    context: Env
    redis: Redis
    app: FastAPI
    client: AsyncClient

    async def account(self, role: str = "user") -> tuple[uuid.UUID, dict[str, str]]:
        """A new account with ``role``, logged in: its id and its headers."""
        user = await _user(self.context)
        if role != "user":
            await self.context.execute(SET_ROLE, role=role, id=user.id)
        assert user.google_sub is not None
        service = AuthService(
            FakeGoogleTokenVerifier(
                GoogleIdentity(google_sub=user.google_sub, email=user.email)
            ),
            JwtTokenCodec(SECRET),
            RedisSessionStore(self.redis, RedisPubSub(self.redis)),
            UserAccountGateway(self.app.state.user_service),
            SessionDurations(access_seconds=900, refresh_seconds=3600),
        )
        tokens = await service.login("google-id-token")
        return user.id, {"Authorization": f"Bearer {tokens.access_token}"}

    async def staff(self, role: str = "moderator") -> dict[str, str]:
        return (await self.account(role))[1]

    async def listed(self, headers: dict[str, str], **params: Any) -> dict[str, Any]:
        """A page of the queue, only with the reviews of the test."""
        response = await self.client.get(
            QUEUE, params={"cursor": FROM_START} | params, headers=headers
        )
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        return body

    async def decide(
        self, review_id: int, decision: str, headers: dict[str, str]
    ) -> Response:
        return await self.client.patch(
            f"{QUEUE}/{review_id}", json={"decision": decision}, headers=headers
        )


@pytest.fixture
def running(
    ctx: Env,  # noqa: F811
    redis: Redis,
    monkeypatch: pytest.MonkeyPatch,
) -> Callable[..., Any]:
    """``async with running() as api``: the app with its lifespan."""

    @asynccontextmanager
    async def start(*, moderation_enabled: bool = False) -> AsyncIterator[Api]:
        monkeypatch.setenv("SCHEDULER_ENABLED", "false")
        monkeypatch.setenv("GOOGLE_CLIENT_IDS", "test.apps.googleusercontent.com")
        monkeypatch.setenv("JWT_SECRET", SECRET)
        monkeypatch.setenv("NASA_API_KEY", "review-api-test-key")
        monkeypatch.setenv("MODERATION_ENABLED", str(moderation_enabled).lower())
        monkeypatch.setattr(app_main, "build_moderation_worker", SteppedWorker().build)
        get_scheduler_settings.cache_clear()
        app = create_app()
        try:
            async with (
                app.router.lifespan_context(app),
                AsyncClient(
                    transport=ASGITransport(app=app), base_url="http://test"
                ) as client,
            ):
                yield Api(ctx, redis, app, client)
        finally:
            get_scheduler_settings.cache_clear()

    return start


@pytest.fixture
async def api(running: Callable[..., Any]) -> AsyncIterator[Api]:
    async with running() as started:
        yield started


Sent = Callable[[], Awaitable[list[tuple[str, dict[str, Any]]]]]


@asynccontextmanager
async def listening(redis: Redis, *channels: str) -> AsyncIterator[Sent]:
    """What is published on ``channels``. The returned call publishes a mark and
    gives everything that arrived before it, so "nothing" needs no waiting."""
    pubsub = redis.pubsub()

    async def next_message() -> dict[str, Any]:
        message: dict[str, Any] | None = await pubsub.get_message(timeout=5)
        assert message is not None, "Redis sent nothing in 5 s"
        return message

    async def sent() -> list[tuple[str, dict[str, Any]]]:
        await redis.publish(channels[0], SENTINEL)
        found: list[tuple[str, dict[str, Any]]] = []
        for _ in range(MAX_READS):
            message = await next_message()
            if message["data"] == SENTINEL:
                return found
            envelope = json.loads(message["data"])
            # The outbox of an approved direct message runs on its own (cycle B).
            if envelope["frame"]["type"] != "dm.message":
                found.append((message["channel"], envelope))
        pytest.fail("the mark never arrived")

    try:
        await pubsub.subscribe(*channels)
        for _ in channels:
            assert (await next_message())["type"] == "subscribe"
        yield sent
    finally:
        await pubsub.aclose()  # type: ignore[no-untyped-call]


async def _room(context: Env, message_id: uuid.UUID) -> str:
    async with context.engine.connect() as connection:
        event_id = await connection.scalar(ROOM_EVENT, {"id": message_id})
    assert event_id is not None
    return RoomTarget.event(event_id).room_name


def _status_envelope(flagged: InReview, status: str) -> dict[str, Any]:
    return {
        "from": None,
        "frame": {
            "type": "moderation.status",
            "payload": {
                "content_type": flagged.kind.value,
                "content_id": str(flagged.content_id),
                "moderation_status": status,
            },
        },
    }


def _item(flagged: InReview, display_name: str | None = "Ada") -> dict[str, Any]:
    return {
        "id": flagged.review_id,
        "content_type": flagged.kind.value,
        "content_id": str(flagged.content_id),
        "version": flagged.version,
        "text": flagged.text,
        "category": flagged.category,
        "author": {"id": str(flagged.author_id), "display_name": display_name},
        "flagged_at": flagged.flagged_at.isoformat().replace("+00:00", "Z"),
        "is_edit": flagged.target == "revision",
        "image_url": (f"/media/{flagged.image_path}" if flagged.image_path else None),
    }


async def _four_in_review(context: Env) -> list[InReview]:
    """One of each target, flagged a minute apart, oldest first."""
    return [
        await in_review(context, target, at=FLAGGED_AT + timedelta(minutes=minute))
        for minute, target in enumerate(TARGETS)
    ]


# --- who may: criteri 1 --------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [("GET", QUEUE, None), ("PATCH", f"{QUEUE}/1", {"decision": "approve"})],
    ids=["queue", "resolve"],
)
async def test_tg812_c1_both_endpoints_require_a_session(
    api: Api, method: str, path: str, payload: dict[str, str] | None
) -> None:
    response = await api.client.request(method, path, json=payload)

    assert_problem(response, 401, INVALID_SESSION)


async def test_tg812_c1_a_plain_user_neither_reads_nor_decides(api: Api) -> None:
    flagged = await in_review(api.context, "chat_message")
    _, headers = await api.account()
    before = await state(api.context, flagged)
    room = await _room(api.context, flagged.content_id)

    async with listening(
        api.redis, direct_user_channel(flagged.author_id), room_channel(room)
    ) as sent:
        queue = await api.client.get(QUEUE, headers=headers)
        decision = await api.decide(flagged.review_id, "approve", headers)

        assert_problem(queue, 403, INSUFFICIENT_ROLE)
        assert_problem(decision, 403, INSUFFICIENT_ROLE)
        assert await sent() == []
    assert await state(api.context, flagged) == before


@pytest.mark.parametrize("role", STAFF)
async def test_tg812_c1_c7_staff_read_and_decide_and_are_recorded(
    api: Api, role: str
) -> None:
    flagged = await in_review(api.context, "post")
    moderator_id, headers = await api.account(role)

    page = await api.listed(headers)
    response = await api.decide(flagged.review_id, "reject", headers)

    assert [item["id"] for item in page["items"]] == [flagged.review_id]
    assert response.status_code == 200, response.text
    review = (await state(api.context, flagged))["review"]
    assert review is not None
    assert review["decision"] == "reject"
    assert review["resolved_by"] == moderator_id
    assert review["resolved_at"] is not None


# --- the queue: criteri 2 ------------------------------------------------------


async def test_tg812_c2_the_queue_gives_each_content_oldest_first(api: Api) -> None:
    flagged = await _four_in_review(api.context)
    headers = await api.staff()

    response = await api.client.get(
        QUEUE, params={"cursor": FROM_START}, headers=headers
    )

    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [_item(each) for each in flagged],
        "next_cursor": None,
    }
    # It carries private content: never cached.
    assert response.headers["cache-control"] == "no-store"


async def test_tg812_c2_a_missing_category_and_display_name_are_null(
    api: Api,
) -> None:
    flagged = await in_review(api.context, "chat_message", category=None)
    await api.context.execute(NO_DISPLAY_NAME, id=flagged.author_id)

    page = await api.listed(await api.staff())

    assert page["items"] == [_item(flagged, display_name=None)]


async def test_tg812_c2_without_parameters_the_queue_starts_at_the_beginning(
    api: Api,
) -> None:
    flagged = await in_review(api.context, "post")

    response = await api.client.get(QUEUE, headers=await api.staff())

    assert response.status_code == 200, response.text
    assert _item(flagged) in response.json()["items"]


@pytest.mark.parametrize("content_type", ["chat_message", "direct_message", "post"])
async def test_tg812_c2_the_queue_filters_by_content_type(
    api: Api, content_type: str
) -> None:
    flagged = await _four_in_review(api.context)

    page = await api.listed(await api.staff(), content_type=content_type)

    assert page["items"] == [
        _item(each) for each in flagged if each.kind.value == content_type
    ]
    assert page["next_cursor"] is None


async def test_tg812_c2_the_next_cursor_gives_the_following_page(api: Api) -> None:
    flagged = await _four_in_review(api.context)
    headers = await api.staff()

    first = await api.listed(headers, limit=3)
    second = await api.listed(headers, limit=3, cursor=first["next_cursor"])

    assert first["items"] == [_item(each) for each in flagged[:3]]
    assert first["next_cursor"] == encode_int_cursor(
        flagged[2].flagged_at, flagged[2].review_id
    )
    assert second == {"items": [_item(flagged[3])], "next_cursor": None}


async def test_tg812_c2_a_page_has_20_reviews_by_default_and_up_to_50(
    api: Api,
) -> None:
    for minute in range(21):
        await in_review(
            api.context, "chat_message", at=FLAGGED_AT + timedelta(minutes=minute)
        )
    headers = await api.staff()

    by_default = await api.listed(headers)
    widest = await api.listed(headers, limit=50)

    assert len(by_default["items"]) == 20
    assert by_default["next_cursor"] is not None
    assert len(widest["items"]) == 21
    assert widest["next_cursor"] is None


@pytest.mark.parametrize(
    "params",
    [
        {"limit": "0"},
        {"limit": "51"},
        {"limit": "deu"},
        {"content_type": "outing"},
        {"content_type": "story"},
        {"cursor": "c" * 257},
    ],
    ids=[
        "limit_0",
        "limit_51",
        "limit_text",
        "content_type",
        "content_type_story",
        "cursor_too_long",
    ],
)
async def test_tg812_c2_a_parameter_out_of_range_is_a_422(
    api: Api, params: dict[str, str]
) -> None:
    response = await api.client.get(QUEUE, params=params, headers=await api.staff())

    assert_problem(response, 422, VALIDATION_ERROR)


@pytest.mark.parametrize(
    "cursor",
    [
        "no-es-un-cursor",
        encode_int_cursor(FLAGGED_AT, INT64_MAX + 1),
        encode_int_cursor(datetime(1, 1, 1, tzinfo=timezone(timedelta(hours=14))), 1),
    ],
    ids=["garbage", "id_beyond_bigint", "date_beyond_utc"],
)
async def test_tg812_c2_a_cursor_the_api_did_not_give_is_a_422(
    api: Api, cursor: str
) -> None:
    response = await api.client.get(
        QUEUE, params={"cursor": cursor}, headers=await api.staff()
    )

    assert_problem(response, 422, INVALID_CURSOR)


async def test_tg812_c2_the_queue_exposes_image_url_only_for_new_posts_with_image(
    api: Api,
) -> None:
    post_with_image = await in_review(
        api.context, "post", at=FLAGGED_AT, image_path="posts/abc.jpg"
    )
    edit_with_image = await in_review(
        api.context, "revision", at=FLAGGED_AT + timedelta(minutes=1)
    )
    post_without_image = await in_review(
        api.context, "post", at=FLAGGED_AT + timedelta(minutes=2)
    )
    chat_message = await in_review(
        api.context, "chat_message", at=FLAGGED_AT + timedelta(minutes=3)
    )

    page = await api.listed(await api.staff())

    assert page["items"] == [
        _item(post_with_image),
        _item(edit_with_image),
        _item(post_without_image),
        _item(chat_message),
    ]
    assert page["items"][0]["image_url"] == "/media/posts/abc.jpg"
    assert page["items"][1]["image_url"] is None
    assert page["items"][2]["image_url"] is None
    assert page["items"][3]["image_url"] is None


# --- deciding: criteris 3 i 6 --------------------------------------------------


@pytest.mark.parametrize("decision", DECISIONS)
@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c3_a_decision_answers_with_the_review_and_tells_the_author(
    api: Api, target: str, decision: str
) -> None:
    flagged = await in_review(api.context, target)
    headers = await api.staff()
    status = STATUS_AFTER[decision]
    author = direct_user_channel(flagged.author_id)

    async with listening(api.redis, author) as sent:
        response = await api.decide(flagged.review_id, decision, headers)

        assert response.status_code == 200, response.text
        assert response.json() == {
            "id": flagged.review_id,
            "content_type": flagged.kind.value,
            "content_id": str(flagged.content_id),
            "version": flagged.version,
            "moderation_status": status,
        }
        assert await sent() == [(author, _status_envelope(flagged, status))]
    assert (await api.listed(headers))["items"] == []


async def test_tg812_c3_approving_a_chat_message_broadcasts_it_to_its_room(
    api: Api,
) -> None:
    flagged = await in_review(api.context, "chat_message")
    room = await _room(api.context, flagged.content_id)
    channel = room_channel(room)

    async with listening(api.redis, channel) as sent:
        response = await api.decide(flagged.review_id, "approve", await api.staff())

        assert response.status_code == 200, response.text
        [(_, envelope)] = await sent()
    assert envelope["from"] is None
    assert envelope["frame"]["type"] == "message"
    assert envelope["frame"]["room"] == room
    message = envelope["frame"]["payload"]
    assert set(message) == MESSAGE_KEYS
    assert message["id"] == str(flagged.content_id)
    assert message["text"] == flagged.text
    assert message["author"]["id"] == str(flagged.author_id)
    assert message["moderation_status"] == "approved"


async def test_tg812_c3_rejecting_a_chat_message_broadcasts_nothing(
    api: Api,
) -> None:
    flagged = await in_review(api.context, "chat_message")
    room = await _room(api.context, flagged.content_id)

    async with listening(api.redis, room_channel(room)) as sent:
        response = await api.decide(flagged.review_id, "reject", await api.staff())

        assert response.status_code == 200, response.text
        assert await sent() == []


@pytest.mark.parametrize(
    ("target", "change"),
    [
        ("chat_message", "resolved"),
        ("chat_message", "deleted"),
        ("chat_message", "approved"),
        ("revision", "other_version"),
        ("direct_message", "rejected"),
    ],
)
async def test_tg812_c6_an_obsolete_review_is_a_409_that_changes_and_sends_nothing(
    api: Api, target: str, change: str
) -> None:
    flagged = await in_review(api.context, target)
    headers = await api.staff()
    channels = [direct_user_channel(flagged.author_id)]
    if target == "chat_message":
        channels.append(room_channel(await _room(api.context, flagged.content_id)))
    await make_obsolete(api.context, flagged, change)
    before = await state(api.context, flagged)

    async with listening(api.redis, *channels) as sent:
        response = await api.decide(flagged.review_id, "approve", headers)

        assert_problem(response, 409, MODERATION_REVIEW_CONFLICT)
        assert await sent() == []
    assert await state(api.context, flagged) == before


async def test_tg812_c6_a_second_decision_does_not_announce_again(api: Api) -> None:
    flagged = await in_review(api.context, "chat_message")
    headers = await api.staff()
    room = await _room(api.context, flagged.content_id)
    first = await api.decide(flagged.review_id, "approve", headers)
    assert first.status_code == 200, first.text
    before = await state(api.context, flagged)

    async with listening(
        api.redis, direct_user_channel(flagged.author_id), room_channel(room)
    ) as sent:
        second = await api.decide(flagged.review_id, "reject", headers)

        assert_problem(second, 409, MODERATION_REVIEW_CONFLICT)
        assert await sent() == []
    assert await state(api.context, flagged) == before


async def test_tg812_c6_an_unknown_review_is_a_404_that_sends_nothing(
    api: Api,
) -> None:
    flagged = await in_review(api.context, "post")

    async with listening(api.redis, direct_user_channel(flagged.author_id)) as sent:
        response = await api.decide(INT64_MAX, "approve", await api.staff())

        assert_problem(response, 404, MODERATION_REVIEW_NOT_FOUND)
        assert await sent() == []


@pytest.mark.parametrize(
    "payload",
    [
        {"decision": "approved"},
        {"decision": None},
        {},
        {"decision": "approve", "resolved_by": str(uuid.UUID(int=1))},
    ],
    ids=["unknown", "null", "missing", "extra_field"],
)
async def test_tg812_c6_a_bad_decision_is_a_422_that_changes_nothing(
    api: Api, payload: dict[str, Any]
) -> None:
    flagged = await in_review(api.context, "post")
    before = await state(api.context, flagged)

    response = await api.client.patch(
        f"{QUEUE}/{flagged.review_id}", json=payload, headers=await api.staff()
    )

    assert_problem(response, 422, VALIDATION_ERROR)
    assert await state(api.context, flagged) == before


@pytest.mark.parametrize(
    "review_id",
    ["abc", "0", "-1", str(INT64_MAX + 1), str(-INT64_MAX - 2)],
    ids=["text", "zero", "negative", "above_bigint", "below_bigint"],
)
async def test_tg812_c6_a_review_id_that_is_not_a_positive_bigint_is_a_422(
    api: Api, review_id: str
) -> None:
    response = await api.client.patch(
        f"{QUEUE}/{review_id}",
        json={"decision": "approve"},
        headers=await api.staff(),
    )

    assert_problem(response, 422, VALIDATION_ERROR)


# --- wiring in app.main --------------------------------------------------------


@pytest.mark.parametrize("moderation_enabled", [False, True], ids=["off", "on"])
async def test_tg812_the_review_works_with_moderation_off_or_on(
    running: Callable[..., Any], moderation_enabled: bool
) -> None:
    # What is already in review is decided by a person whatever the setting.
    async with running(moderation_enabled=moderation_enabled) as api:
        flagged = await in_review(api.context, "post")
        headers = await api.staff()

        page = await api.listed(headers)
        response = await api.decide(flagged.review_id, "approve", headers)

    assert page["items"] == [_item(flagged)]
    assert response.status_code == 200, response.text


async def test_tg812_c3_the_review_uses_the_listener_and_notifier_of_the_worker(
    running: Callable[..., Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    listeners: list[list[ModeratedRef]] = []
    notifiers: list[list[ModeratedRef]] = []
    build_listener = app_main.build_approval_listener

    class Listener:
        def __init__(self, *args: Any) -> None:
            self.real = build_listener(*args)
            self.told: list[ModeratedRef] = []
            listeners.append(self.told)

        async def approved(self, ref: ModeratedRef) -> None:
            self.told.append(ref)
            await self.real.approved(ref)

    class Notifier(PubSubModerationStatusNotifier):
        def __init__(self, *args: Any) -> None:
            super().__init__(*args)
            self.told: list[ModeratedRef] = []
            notifiers.append(self.told)

        async def resolved(self, ref: ModeratedRef) -> None:
            self.told.append(ref)
            await super().resolved(ref)

    monkeypatch.setattr(app_main, "build_approval_listener", Listener)
    monkeypatch.setattr(app_main, "PubSubModerationStatusNotifier", Notifier)

    async with running() as api:
        flagged = await in_review(api.context, "chat_message")
        response = await api.decide(flagged.review_id, "approve", await api.staff())

    assert response.status_code == 200, response.text
    ref = ModeratedRef(
        kind=flagged.kind, content_id=flagged.content_id, version=flagged.version
    )
    # Built once each: the instances of the worker are those of the review.
    assert listeners == [[ref]]
    assert notifiers == [[ref]]


# --- OpenAPI -------------------------------------------------------------------

CONTRACT = {
    ("/api/admin/moderation-reviews", "get"): (
        "list_moderation_reviews",
        ("401", "403", "422", "503"),
    ),
    ("/api/admin/moderation-reviews/{review_id}", "patch"): (
        "resolve_moderation_review",
        ("400", "401", "403", "404", "409", "422", "503"),
    ),
}


def _schema_of(spec: dict[str, Any], node: dict[str, Any]) -> dict[str, Any]:
    """``node``, following its ``$ref`` if it is one."""
    if "$ref" not in node:
        return node
    found: dict[str, Any] = spec["components"]["schemas"][
        node["$ref"].rsplit("/", 1)[-1]
    ]
    return found


@pytest.mark.parametrize(("path", "method"), list(CONTRACT))
def test_tg812_the_openapi_documents_each_review_operation(
    path: str, method: str
) -> None:
    operation = create_app().openapi()["paths"][path][method]
    operation_id, error_statuses = CONTRACT[(path, method)]

    assert operation["operationId"] == operation_id
    assert operation["tags"] == ["admin"]
    assert set(operation["responses"]) == {"200", *error_statuses}
    for status in error_statuses:
        assert operation["responses"][status]["content"] == {
            "application/problem+json": {
                "schema": {"$ref": "#/components/schemas/ProblemDetails"}
            }
        }, status


def test_tg812_the_openapi_describes_the_queue_and_the_decision() -> None:
    spec = create_app().openapi()
    queue = spec["paths"]["/api/admin/moderation-reviews"]["get"]
    resolve = spec["paths"]["/api/admin/moderation-reviews/{review_id}"]["patch"]

    parameters = {p["name"]: p["schema"] for p in queue["parameters"]}
    assert set(parameters) == {"content_type", "cursor", "limit"}
    assert (
        parameters["limit"]["minimum"],
        parameters["limit"]["maximum"],
        parameters["limit"]["default"],
    ) == (1, 50, 20)

    page = _schema_of(
        spec, queue["responses"]["200"]["content"]["application/json"]["schema"]
    )
    assert set(page["required"]) == {"items", "next_cursor"}
    item = _schema_of(spec, page["properties"]["items"]["items"])
    assert set(item["required"]) == {
        "id",
        "content_type",
        "content_id",
        "version",
        "text",
        "category",
        "author",
        "flagged_at",
        "is_edit",
        "image_url",
    }
    author = _schema_of(spec, item["properties"]["author"])
    assert set(author["required"]) == {"id", "display_name"}

    body = _schema_of(
        spec, resolve["requestBody"]["content"]["application/json"]["schema"]
    )
    assert body["required"] == ["decision"]
    assert body["additionalProperties"] is False
    decision = _schema_of(spec, body["properties"]["decision"])
    assert decision["enum"] == ["approve", "reject"]
    resolved = _schema_of(
        spec, resolve["responses"]["200"]["content"]["application/json"]["schema"]
    )
    assert set(resolved["required"]) == {
        "id",
        "content_type",
        "content_id",
        "version",
        "moderation_status",
    }
