"""ChatWsHandler of the rooms ``chat:outing:<outing_id>`` (TG-668, PR 4).

The handler of the event is reused: ``ChatWsHandler(..., kind="outing")`` (the
default stays ``"event"``) parses the room with the prefix of its kind and asks
the service for the ``RoomTarget.outing`` of the id. The prefix constant of the
outings is ``CHAT_OUTING_ROOM_PREFIX`` in the same module.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.application.chat.chat_service import ChatService
from app.application.realtime.room_handler import RoomHandler, RoomRequest
from app.application.shared.errors import ForbiddenError
from app.application.users.user_service import UserService
from app.domain.chat.models import ChatAuthor, ChatMessage
from app.domain.shared.errors import NotFoundError, ValidationError
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.chat.ws_handler import (
    CHAT_OUTING_ROOM_PREFIX,
    CHAT_ROOM_PREFIX,
    ChatWsHandler,
)
from tests.fakes.chat import ChatFakes
from tests.fakes.users import InMemoryUserRepository
from tests.unit.infrastructure.chat.test_chat_ws_handler import SUB, account


@pytest.fixture
def env() -> ChatFakes:
    return ChatFakes()


@pytest.fixture
def accounts(env: ChatFakes) -> InMemoryUserRepository:
    return InMemoryUserRepository(account(env.user, SUB))


@pytest.fixture
def handler(env: ChatFakes, accounts: InMemoryUserRepository) -> ChatWsHandler:
    service = ChatService(env, env, env, env, env, outing_participants=env)
    users = UserService(accounts)
    return ChatWsHandler(lambda: service, lambda: users, kind="outing")


def _request(env: ChatFakes, conn: str = "c-1", room: str | None = None) -> RoomRequest:
    return RoomRequest(
        sub=SUB, conn_id=conn, room=room or f"{CHAT_OUTING_ROOM_PREFIX}{env.outing}"
    )


def _payload(text: str, key: uuid.UUID | None = None) -> dict[str, Any]:
    return {"text": text, "client_message_id": str(key or uuid.uuid4())}


def test_tg668_the_prefix_of_the_outing_rooms() -> None:
    assert CHAT_OUTING_ROOM_PREFIX == "chat:outing:"
    assert CHAT_ROOM_PREFIX == "chat:event:"  # the event one is untouched


def test_tg668_it_is_a_room_handler(handler: ChatWsHandler) -> None:
    candidate: RoomHandler = handler

    assert candidate is handler


async def test_tg668_subscribing_checks_the_participation_in_the_outing(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    await handler.subscribe(_request(env))

    assert env.calls[:2] == ["outing", "participant"]
    assert "subscription" not in env.calls
    assert env.messages == []


async def test_tg668_subscribing_without_being_a_participant_is_forbidden(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    env.participant = False

    with pytest.raises(ForbiddenError) as exc:
        await handler.subscribe(_request(env))

    assert exc.value.code == "FORBIDDEN"


async def test_tg668_subscribing_to_an_unknown_outing_is_outing_not_found(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    env.missing = True

    with pytest.raises(NotFoundError) as exc:
        await handler.subscribe(_request(env))

    assert exc.value.code == "OUTING_NOT_FOUND"


async def test_tg668_a_message_is_sent_to_the_outing_with_the_connection_as_origin(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    # TG-81 (#711): at send, only the retry of an approved message is published
    approved = ChatMessage(
        id=uuid.uuid7(),
        room_id=env.outing_room.id,
        author=ChatAuthor(id=env.user, name=None),
        client_message_id=uuid.uuid4(),
        text="hola",
        sent_at=datetime.now(UTC) - timedelta(minutes=1),
        moderation_status=ModerationStatus.APPROVED,
    )
    env.messages.append(approved)

    ack = await handler.message(
        _request(env, conn="conn-5"), _payload(" hola ", approved.client_message_id)
    )

    [stored] = env.messages
    assert stored == approved
    assert stored.text == "hola"
    assert stored.room_id == env.outing_room.id
    assert stored.author.id == env.user
    room = f"{CHAT_OUTING_ROOM_PREFIX}{env.outing}"
    assert env.channels == [f"room:{room}"]
    envelope = json.loads(env.published[0])
    assert envelope["from"] == "conn-5"
    assert envelope["frame"]["room"] == room
    dto = envelope["frame"]["payload"]
    assert "client_message_id" not in dto
    assert ack == {
        "id": dto["id"],
        "sent_at": dto["sent_at"],
        "moderation_status": "approved",
    }


async def test_tg668_a_message_of_a_user_who_is_not_a_participant_is_forbidden(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    env.participant = False

    with pytest.raises(ForbiddenError):
        await handler.message(_request(env), _payload("hola"))

    assert env.messages == [] and env.published == []


@pytest.mark.parametrize(
    "suffix",
    ["", "not-a-uuid", uuid.UUID(int=1).hex, str(uuid.UUID(int=1)) + "-x"],
    ids=["empty", "text", "no-hyphens", "trailing"],
)
@pytest.mark.parametrize("action", ["subscribe", "unsubscribe", "message"])
async def test_tg668_a_malformed_outing_id_in_the_room_is_a_validation_error(
    handler: ChatWsHandler, env: ChatFakes, action: str, suffix: str
) -> None:
    bad = _request(env, room=f"{CHAT_OUTING_ROOM_PREFIX}{suffix}")
    call = (
        handler.message(bad, _payload("hola"))
        if action == "message"
        else getattr(handler, action)(bad)
    )

    with pytest.raises(ValidationError) as exc:
        await call

    assert exc.value.code == "VALIDATION_ERROR"
    assert env.calls == []


async def test_tg668_the_outing_handler_does_not_accept_an_event_room(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    # Each prefix has its own handler: an id behind the other prefix is not valid.
    wrong = _request(env, room=f"{CHAT_ROOM_PREFIX}{env.event}")

    with pytest.raises(ValidationError) as exc:
        await handler.subscribe(wrong)

    assert exc.value.code == "VALIDATION_ERROR"
    assert env.calls == []


async def test_tg668_unsubscribing_needs_no_permission_and_touches_nothing(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    env.participant = False

    await handler.unsubscribe(_request(env))

    assert env.calls == []


async def test_tg668_the_default_kind_of_the_handler_is_still_the_event(
    env: ChatFakes, accounts: InMemoryUserRepository
) -> None:
    service = ChatService(env, env, env, env, env, outing_participants=env)
    users = UserService(accounts)
    event_handler = ChatWsHandler(lambda: service, lambda: users)

    await event_handler.subscribe(
        RoomRequest(sub=SUB, conn_id="c", room=f"{CHAT_ROOM_PREFIX}{env.event}")
    )

    assert env.calls[:2] == ["event", "subscription"]
