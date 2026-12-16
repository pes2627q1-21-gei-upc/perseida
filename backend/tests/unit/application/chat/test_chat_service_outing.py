"""ChatService with the room of an outing (TG-668, PR 4).

The service is generalised, not duplicated: a ``RoomTarget`` (event or outing)
picks the access check (``EventSubscriptions.is_subscribed`` or
``OutingParticipation.is_participant``) and the pub/sub room; every other flow
(rate limit, idempotency, history) is the one of the event.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.chat.chat_service import ChatService
from app.application.chat.errors import RateLimitedError
from app.application.shared.errors import ExternalServiceError, ForbiddenError
from app.domain.chat.errors import CHAT_IDEMPOTENCY_CONFLICT, CHAT_INVALID_LIMIT
from app.domain.chat.models import ChatAuthor, ChatMessage, RoomTarget
from app.domain.shared.errors import (
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.domain.shared.moderation import ModerationStatus
from tests.fakes.chat import ChatFakes


@pytest.fixture
def env() -> ChatFakes:
    return ChatFakes()


@pytest.fixture
def target(env: ChatFakes) -> RoomTarget:
    return RoomTarget.outing(env.outing)


@pytest.fixture
def service(env: ChatFakes) -> ChatService:
    return ChatService(env, env, env, env, env, outing_participants=env)


async def _send(
    service: ChatService,
    env: ChatFakes,
    target: RoomTarget,
    text: str = "hola",
    key: uuid.UUID | None = None,
    origin: str | None = None,
) -> ChatMessage:
    return await service.send_message(
        env.user,
        target,
        text,
        client_message_id=key or uuid.uuid4(),
        author_name=None,
        origin=origin,
    )


async def test_tg668_send_flow_of_an_outing_checks_the_participation(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    message = await _send(service, env, target, " hola ")

    assert message.text == "hola"
    assert message.room_id == env.outing_room.id
    # TG-81 (#711): not published at send; the worker fans it out once approved
    assert env.calls == ["outing", "participant", "room", "find", "rate", "save"]
    assert "subscription" not in env.calls
    assert env.messages == [message]


async def test_tg668_the_flow_of_an_event_does_not_ask_for_participation(
    service: ChatService, env: ChatFakes
) -> None:
    await _send(service, env, RoomTarget.event(env.event))

    assert "participant" not in env.calls
    assert env.calls[:3] == ["event", "subscription", "room"]


def _approved_in_outing(env: ChatFakes) -> ChatMessage:
    """A message of ``env.user`` in the room of the outing, already approved by
    the worker (TG-81, #711) and not published in the cooldown."""
    message = ChatMessage(
        id=uuid.uuid7(),
        room_id=env.outing_room.id,
        author=ChatAuthor(id=env.user, name=None),
        client_message_id=uuid.uuid4(),
        text="hola",
        sent_at=datetime.now(UTC) - timedelta(minutes=1),
        moderation_status=ModerationStatus.APPROVED,
    )
    env.messages.append(message)
    return message


async def test_tg668_the_message_is_published_in_the_room_of_the_outing(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    # TG-81 (#711): at send, only the retry of an approved message is published
    message = _approved_in_outing(env)

    await _send(service, env, target, key=message.client_message_id, origin="conn-1")

    room = f"chat:outing:{env.outing}"
    assert env.channels == [f"room:{room}"]
    envelope = json.loads(env.published[0])
    assert envelope["from"] == "conn-1"
    assert envelope["frame"]["type"] == "message"
    assert envelope["frame"]["room"] == room
    assert envelope["frame"]["payload"] == {
        **message.model_dump(
            mode="json", exclude={"client_message_id", "hidden", "image_path"}
        ),
        "moderation_status": "approved",
    }


async def test_tg668_an_outing_and_an_event_with_the_same_uuid_publish_apart(
    env: ChatFakes,
) -> None:
    # The channel comes from the kind of the target, not from a hard-coded prefix.
    # TG-81 (#711): the worker's publisher fans out the approved messages.
    same = uuid.uuid7()
    env.event = env.outing = same
    env.room = env.room.model_copy(update={"event_id": same})
    env.outing_room = env.outing_room.model_copy(update={"outing_id": same})
    from app.application.chat.chat_service import ApprovedMessagePublisher

    service = ChatService(env, env, env, env, env, outing_participants=env)
    publisher = ApprovedMessagePublisher(env, env)
    of_event = await _send(service, env, RoomTarget.event(same))
    of_outing = await _send(service, env, RoomTarget.outing(same))
    env.messages[:] = [
        m.model_copy(update={"moderation_status": ModerationStatus.APPROVED})
        for m in env.messages
    ]

    await publisher.publish(of_event.id)
    await publisher.publish(of_outing.id)

    assert env.channels == [f"room:chat:event:{same}", f"room:chat:outing:{same}"]


async def test_tg668_a_non_participant_is_forbidden_and_no_room_is_created(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    env.participant = False

    with pytest.raises(ForbiddenError) as error:
        await _send(service, env, target)

    assert error.value.code == "FORBIDDEN"
    assert env.calls == ["outing", "participant"]
    assert not env.messages and not env.published


@pytest.mark.parametrize("operation", ["room", "open", "history", "send"])
async def test_tg668_every_operation_needs_to_be_a_participant(
    service: ChatService, env: ChatFakes, target: RoomTarget, operation: str
) -> None:
    env.participant = False

    with pytest.raises(ForbiddenError) as error:
        if operation == "room":
            await service.get_or_create_room(env.user, target)
        elif operation == "open":
            await service.open_room(env.user, target)
        elif operation == "history":
            await service.history(env.user, target)
        else:
            await _send(service, env, target)

    assert error.value.code == "FORBIDDEN"
    assert "room" not in env.calls


async def test_tg668_another_user_is_not_a_participant(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    with pytest.raises(ForbiddenError):
        await service.get_or_create_room(uuid.uuid7(), target)


async def test_tg668_an_unknown_outing_is_not_found_before_the_participation(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    env.missing = True
    env.participant = False

    with pytest.raises(NotFoundError) as error:
        await _send(service, env, target)

    assert error.value.code == "OUTING_NOT_FOUND"
    assert env.calls == ["outing"]


async def test_tg668_the_room_of_an_outing_is_idempotent(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    first = await service.get_or_create_room(env.user, target)
    second = await service.get_or_create_room(env.user, target)

    assert first == second == env.outing_room
    assert first.outing_id == env.outing


async def test_tg668_open_room_returns_the_latest_message_of_the_outing(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    empty = await service.open_room(env.user, target)
    assert empty.room == env.outing_room
    assert empty.last_message is None
    now = datetime.now(UTC)
    env.messages = [
        ChatMessage(
            id=uuid.uuid7(),
            room_id=env.outing_room.id,
            author=ChatAuthor(id=env.user, name=None),
            client_message_id=uuid.uuid4(),
            text=str(i),
            sent_at=now + timedelta(seconds=i),
        )
        for i in range(3)
    ]

    summary = await service.open_room(env.user, target)

    assert summary.last_message == env.messages[2]


async def test_tg668_the_rate_limit_applies_to_the_outing_room(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    env.allowed = False

    with pytest.raises(RateLimitedError):
        await _send(service, env, target)

    assert env.calls[-1] == "rate"
    assert not env.messages and not env.published


async def test_tg81_a_message_of_the_outing_is_stored_pending_without_moderation(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    # TG-81 (#709): tambe a la sala d'una sortida el missatge es desa pending
    message = await _send(service, env, target)

    assert message.moderation_status is ModerationStatus.PENDING
    assert env.messages == [message]
    assert env.published == []  # TG-81 (#711): the worker publishes it, approved


async def test_tg668_an_empty_text_is_rejected_before_the_rate_limit(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    with pytest.raises(ValidationError):
        await _send(service, env, target, "  ")

    assert "rate" not in env.calls


async def test_tg668_a_publish_failure_keeps_the_message_of_the_outing(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    # TG-81 (#711): the publish at send is the one of the retry of an approved one
    key = _approved_in_outing(env).client_message_id
    env.fail_publish = True

    with pytest.raises(ExternalServiceError) as error:
        await _send(service, env, target, key=key)

    assert error.value.code == "PUBSUB_UNAVAILABLE"
    assert len(env.messages) == 1


async def test_tg668_an_identical_retry_in_the_outing_room_is_not_stored_again(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    key = uuid.uuid4()
    first = await _send(service, env, target, key=key)
    env.calls.clear()

    second = await _send(service, env, target, key=key)

    assert second.id == first.id
    assert env.messages == [first]
    # TG-81 (#711): still pending: neither published nor the guard asked
    assert env.calls == ["outing", "participant", "room", "find"]
    assert env.published == []


async def test_tg668_the_same_key_for_another_room_is_an_idempotency_conflict(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    # A key used in the room of the event cannot be reused for the one of the outing.
    key = uuid.uuid4()
    await _send(service, env, RoomTarget.event(env.event), key=key)

    with pytest.raises(ConflictError) as error:
        await _send(service, env, target, key=key)

    assert error.value.code == CHAT_IDEMPOTENCY_CONFLICT
    assert len(env.messages) == 1


async def test_tg668_the_history_of_an_outing_pages_newest_first(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    room = await service.get_or_create_room(env.user, target)
    now = datetime.now(UTC)
    env.messages = [
        ChatMessage(
            id=uuid.uuid7(),
            room_id=room.id,
            author=ChatAuthor(id=env.user, name=None),
            client_message_id=uuid.uuid4(),
            text=str(i),
            sent_at=now + timedelta(seconds=i),
        )
        for i in range(55)
    ]
    # a message of the room of the event never shows up in the outing history
    env.messages.append(
        ChatMessage(
            id=uuid.uuid7(),
            room_id=env.room.id,
            author=ChatAuthor(id=env.user, name=None),
            client_message_id=uuid.uuid4(),
            text="of the event",
            sent_at=now + timedelta(seconds=99),
        )
    )

    first = await service.history(env.user, target)
    second = await service.history(env.user, target, before=first.next_cursor)

    assert len(first.messages) == 50
    assert first.next_cursor is not None
    assert second.next_cursor is None
    assert [m.text for m in first.messages + second.messages] == [
        str(i) for i in reversed(range(55))
    ]


async def test_tg668_the_history_of_an_outing_validates_the_limit(
    service: ChatService, env: ChatFakes, target: RoomTarget
) -> None:
    for limit in (0, 51):
        with pytest.raises(ValidationError) as error:
            await service.history(env.user, target, limit=limit)
        assert error.value.code == CHAT_INVALID_LIMIT


async def test_tg668_the_list_of_rooms_holds_the_rooms_of_events_and_outings(
    service: ChatService, env: ChatFakes
) -> None:
    env.outing_room_listed = True

    rooms = await service.list_rooms(env.user)

    assert sorted(r.room.kind for r in rooms) == ["event", "outing"]
    assert {r.room.target for r in rooms} == {
        RoomTarget.event(env.event),
        RoomTarget.outing(env.outing),
    }
