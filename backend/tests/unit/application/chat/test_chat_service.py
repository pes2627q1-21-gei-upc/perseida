import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

import pytest

from app.application.chat.chat_service import ChatService
from app.application.chat.errors import RateLimitedError
from app.application.realtime.errors import RATE_LIMITED
from app.application.shared.errors import ExternalServiceError, ForbiddenError
from app.domain.chat.errors import CHAT_INVALID_CURSOR, CHAT_INVALID_LIMIT
from app.domain.chat.models import ChatAuthor, ChatMessage, RoomTarget
from app.domain.shared.errors import (
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.domain.shared.moderation import ModerationStatus
from tests.fakes.activity_log import FakeActivityTracker
from tests.fakes.chat import ChatFakes

if TYPE_CHECKING:
    from app.application.chat.chat_service import ApprovedMessagePublisher


@pytest.fixture
def env() -> ChatFakes:
    return ChatFakes()


@pytest.fixture
def service(env: ChatFakes) -> ChatService:
    return ChatService(env, env, env, env, env, outing_participants=env)


@pytest.fixture
def publisher(env: ChatFakes) -> ApprovedMessagePublisher:
    # Imported here (TG-81, #711): the other tests of the file do not need it.
    from app.application.chat.chat_service import ApprovedMessagePublisher

    return ApprovedMessagePublisher(env, env)


async def test_tg439_send_flow_and_cleaned_text(
    service: ChatService, env: ChatFakes
) -> None:
    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        " hola ",
        client_message_id=uuid.uuid4(),
        author_name=None,
    )
    assert message.text == "hola"
    # TG-81 (#711): stored and queued, not published: the worker fans it out
    # once approved (its envelope: test_tg81_t5_the_publisher_fans_out_...)
    assert env.calls == ["event", "subscription", "room", "find", "rate", "save"]
    assert env.messages == [message]
    assert env.published == []
    assert env.channels == []


async def test_tg439_validation_stops_before_rate(
    service: ChatService, env: ChatFakes
) -> None:
    with pytest.raises(ValidationError):
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "  ",
            client_message_id=uuid.uuid4(),
            author_name=None,
        )
    assert env.calls == ["event", "subscription", "room"]


async def test_tg439_forbidden_prevents_access(
    service: ChatService, env: ChatFakes
) -> None:
    env.subscribed = False
    with pytest.raises(ForbiddenError):
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hello",
            client_message_id=uuid.uuid4(),
            author_name=None,
        )
    assert env.calls == ["event", "subscription"]
    assert not env.messages and not env.published
    with pytest.raises(ForbiddenError):
        await service.history(env.user, RoomTarget.event(env.event))


@pytest.mark.parametrize("operation", ["room", "history", "send"])
async def test_tg64_unauthorized_user_does_not_create_room(
    service: ChatService, env: ChatFakes, operation: str
) -> None:
    env.subscribed = False
    with pytest.raises(ForbiddenError):
        if operation == "room":
            await service.get_or_create_room(env.user, RoomTarget.event(env.event))
        elif operation == "history":
            await service.history(env.user, RoomTarget.event(env.event))
        else:
            await service.send_message(
                env.user,
                RoomTarget.event(env.event),
                "hello",
                client_message_id=uuid.uuid4(),
                author_name=None,
            )
    assert "room" not in env.calls


async def test_tg439_rate_limit_stops_flow(
    service: ChatService, env: ChatFakes
) -> None:
    env.allowed = False
    with pytest.raises(RateLimitedError) as error:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hello",
            client_message_id=uuid.uuid4(),
            author_name=None,
        )
    assert error.value.code == RATE_LIMITED
    assert env.calls == ["event", "subscription", "room", "find", "rate"]


async def test_tg81_a_message_is_stored_pending_without_being_moderated(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-81 (#709): el missatge es desa pending; el modera el worker de la cua
    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hello",
        client_message_id=uuid.uuid4(),
        author_name=None,
    )

    assert message.moderation_status is ModerationStatus.PENDING
    assert env.messages == [message]
    assert env.messages[0].moderation_status is ModerationStatus.PENDING
    # TG-81 (#711): a pending message is not published (the frame of an approved
    # one keeps hiding the status: test_tg81_t5_the_published_payload_...)
    assert env.calls[-2:] == ["rate", "save"]
    assert env.published == []


async def test_tg442_save_failure_does_not_publish(
    service: ChatService, env: ChatFakes
) -> None:
    env.fail_save = True
    with pytest.raises(ExternalServiceError):
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hello",
            client_message_id=uuid.uuid4(),
            author_name=None,
        )
    assert "publish" not in env.calls
    assert not env.messages and not env.published


async def test_tg81_t5_a_new_message_is_neither_published_nor_marked(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-81 (#711): un missatge nou no es difon en enviar-lo (el difon el worker en
    # aprovar-lo); amb el pub/sub o el guard caiguts l'enviament va igual
    env.fail_publish = True
    env.fail_mark = True
    env.fail_recent = True

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hello",
        client_message_id=uuid.uuid4(),
        origin="conn-1",
        author_name=None,
    )

    assert [m.text for m in env.messages] == ["hello"]
    assert env.messages == [message]
    assert "publish" not in env.calls
    assert "mark" not in env.calls
    assert "recent" not in env.calls
    assert env.published == []
    assert env.recent == set()


async def test_tg439_missing_event_is_404_before_subscription(
    service: ChatService, env: ChatFakes
) -> None:
    env.missing = True
    env.subscribed = False
    with pytest.raises(NotFoundError):
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hello",
            client_message_id=uuid.uuid4(),
            author_name=None,
        )
    assert env.calls == ["event"]


async def test_tg439_room_idempotent_and_missing(
    service: ChatService, env: ChatFakes
) -> None:
    first = await service.get_or_create_room(env.user, RoomTarget.event(env.event))
    second = await service.get_or_create_room(env.user, RoomTarget.event(env.event))
    assert second == first
    env.missing = True
    with pytest.raises(NotFoundError):
        await service.get_or_create_room(env.user, RoomTarget.event(env.event))


async def test_tg453_open_room_returns_the_latest_message(
    service: ChatService, env: ChatFakes
) -> None:
    empty = await service.open_room(env.user, RoomTarget.event(env.event))
    assert empty.room == env.room
    assert empty.last_message is None
    now = datetime.now(UTC)
    env.messages = [
        ChatMessage(
            id=uuid.uuid7(),
            room_id=env.room.id,
            author=ChatAuthor(id=env.user, name=None),
            client_message_id=uuid.uuid4(),
            text=str(i),
            sent_at=now + timedelta(seconds=i),
        )
        for i in range(3)
    ]
    summary = await service.open_room(env.user, RoomTarget.event(env.event))
    assert summary.last_message == env.messages[2]


async def test_tg453_open_room_requires_subscription_and_event(
    service: ChatService, env: ChatFakes
) -> None:
    env.subscribed = False
    with pytest.raises(ForbiddenError):
        await service.open_room(env.user, RoomTarget.event(env.event))
    assert "room" not in env.calls
    env.subscribed = True
    env.missing = True
    with pytest.raises(NotFoundError):
        await service.open_room(env.user, RoomTarget.event(env.event))


async def test_tg439_cursor_order_and_limits(
    service: ChatService, env: ChatFakes
) -> None:
    room = await service.get_or_create_room(env.user, RoomTarget.event(env.event))
    now = datetime.now(UTC)
    env.messages = [
        ChatMessage(
            id=uuid.uuid7(),
            room_id=room.id,
            author=ChatAuthor(id=env.user, name=None),
            client_message_id=uuid.uuid4(),
            text=str(i),
            sent_at=now + timedelta(seconds=i // 2),
        )
        for i in range(55)
    ]
    first = await service.history(env.user, RoomTarget.event(env.event))
    second = await service.history(
        env.user, RoomTarget.event(env.event), before=first.next_cursor
    )
    assert len(first.messages) == 50
    assert first.next_cursor is not None
    assert second.next_cursor is None
    assert [m.id for m in first.messages + second.messages] == [
        m.id
        for m in sorted(env.messages, key=lambda m: (m.sent_at, m.id), reverse=True)
    ]
    for cursor in ["bad!", "", "YWJj"]:
        with pytest.raises(ValidationError) as cursor_error:
            await service.history(env.user, RoomTarget.event(env.event), before=cursor)
        assert cursor_error.value.code == CHAT_INVALID_CURSOR
    for limit in [0, 51]:
        with pytest.raises(ValidationError) as limit_error:
            await service.history(env.user, RoomTarget.event(env.event), limit=limit)
        assert limit_error.value.code == CHAT_INVALID_LIMIT


async def test_tg439_list_only_subscribed(service: ChatService, env: ChatFakes) -> None:
    await service.get_or_create_room(env.user, RoomTarget.event(env.event))
    rooms = await service.list_rooms(env.user)
    assert [r.room.event_id for r in rooms] == [env.event]
    assert await service.list_rooms(uuid.uuid7()) == []


def test_tg442_rate_limit_maps_to_http_429() -> None:
    from app.infrastructure.api.error_handlers import resolve_status

    assert resolve_status(RateLimitedError("RATE_LIMITED")) == 429


async def test_tg439_deep_cursor_is_validation_error(
    service: ChatService, env: ChatFakes
) -> None:
    import base64

    cursor = (
        base64.urlsafe_b64encode(("[" * 2000 + "]" * 2000).encode())
        .decode()
        .rstrip("=")
    )
    with pytest.raises(ValidationError):
        await service.history(env.user, RoomTarget.event(env.event), before=cursor)


async def test_tg459_published_envelope_carries_the_origin_of_the_connection(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-81 (#711): only the retry of an approved message is published at send
    message = _approved(env)

    await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=message.client_message_id,
        origin="conn-1",
        author_name=None,
    )

    envelope = json.loads(env.published[0])
    assert envelope["from"] == "conn-1"
    assert envelope["frame"]["type"] == "message"
    assert envelope["frame"]["room"] == f"chat:event:{env.event}"
    assert envelope["frame"]["payload"] == {
        **message.model_dump(
            mode="json", exclude={"client_message_id", "hidden", "image_path"}
        ),
        "moderation_status": "approved",
    }


@pytest.mark.parametrize("explicit_none", [True, False], ids=["origin=None", "default"])
async def test_tg459_without_origin_the_envelope_has_no_sender(
    service: ChatService, env: ChatFakes, explicit_none: bool
) -> None:
    key = _approved(env).client_message_id
    if explicit_none:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            origin=None,
            author_name=None,
        )
    else:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )

    assert json.loads(env.published[0])["from"] is None


# --- TG-654: idempotencia de l'enviament (client_message_id) --------------------


def _stored(env: ChatFakes, **overrides: object) -> ChatMessage:
    """A message already stored for ``env.user`` under a ``client_message_id``."""
    fields: dict[str, object] = {
        "id": uuid.uuid7(),
        "room_id": env.room.id,
        "author": ChatAuthor(id=env.user, name=None),
        "client_message_id": uuid.uuid4(),
        "text": "hola",
        "sent_at": datetime.now(UTC) - timedelta(minutes=1),
    }
    fields.update(overrides)
    return ChatMessage(**fields)


def _approved(env: ChatFakes, **overrides: object) -> ChatMessage:
    """A message of ``env.user`` already approved by the worker (TG-81, #711),
    stored in ``env`` and not published in the cooldown."""
    message = _stored(env, moderation_status=ModerationStatus.APPROVED, **overrides)
    env.messages.append(message)
    return message


async def test_tg654_a_new_message_keeps_the_client_message_id_and_looks_up_first(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: el flux normal desa la clau; la cerca va abans de limiter i moderador
    key = uuid.uuid4()

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert message.client_message_id == key
    assert env.messages == [message]
    assert env.calls == ["event", "subscription", "room", "find", "rate", "save"]


async def test_tg654_an_identical_retry_returns_the_stored_message_without_new_work(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: duplicat identic = no modera, no compta al rate limit, no desa;
    # TG-81 (#711): encara pending, ni es publica ni es consulta el guard
    key = uuid.uuid4()
    first = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )
    env.calls.clear()

    second = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert (second.id, second.sent_at) == (first.id, first.sent_at)
    assert env.messages == [first]
    assert env.calls == ["event", "subscription", "room", "find"]
    assert env.published == []


async def test_tg654_an_identical_retry_republishes_the_original_message(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: es republica (fora del cooldown): la primera difusio potser no va arribar
    # TG-81 (#711): nomes si ja es aprovat (l'ha difos el worker)
    first = _approved(env)
    key = first.client_message_id

    await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        origin="conn-2",
        author_name=None,
    )

    assert len(env.published) == 1
    envelope = json.loads(env.published[0])
    assert envelope["from"] == "conn-2"
    assert envelope["frame"]["room"] == f"chat:event:{env.event}"
    assert envelope["frame"]["payload"] == {
        **first.model_dump(
            mode="json", exclude={"client_message_id", "hidden", "image_path"}
        ),
        "moderation_status": "approved",
    }
    assert env.calls == [
        "event",
        "subscription",
        "room",
        "find",
        "recent",
        "publish",
        "mark",
    ]


async def test_tg740_a_retry_of_a_hidden_message_does_not_republish_it(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-740 (review de la PR #234): un reintent no pot tornar a difondre el
    # text d'un missatge que la moderacio ha ocultat
    # TG-81 (#711): aprovat i fora del cooldown: sense ocultar, es republicaria
    hidden = _approved(env, hidden=True)
    key = hidden.client_message_id

    retried = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert retried == hidden
    assert env.published == []
    assert env.calls == ["event", "subscription", "room", "find"]


async def test_tg654_a_retry_is_identical_when_the_cleaned_text_is_the_same(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: es compara el text net (retallat), no el cru
    key = uuid.uuid4()
    first = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    second = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "  hola \n",
        client_message_id=key,
        author_name=None,
    )

    assert second.id == first.id
    assert env.messages == [first]


async def test_tg654_an_identical_retry_ignores_the_rate_limit(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: un limit esgotat no bloqueja el retry (TG-81: ja no hi ha moderador)
    key = uuid.uuid4()
    first = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )
    env.allowed = False
    env.calls.clear()

    second = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert second.id == first.id
    assert "rate" not in env.calls


async def test_tg654_an_identical_retry_still_reports_a_pubsub_failure(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: si la republicacio falla, el client ha de poder tornar a provar
    key = _approved(env).client_message_id
    env.fail_publish = True

    with pytest.raises(ExternalServiceError) as error:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )

    assert error.value.code == "PUBSUB_UNAVAILABLE"
    assert len(env.messages) == 1
    assert "mark" not in env.calls


async def test_tg654_the_same_key_with_another_text_is_an_idempotency_conflict(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: ConflictError (409) amb codi nou; no desa, no modera, no republica
    key = uuid.uuid4()
    first = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )
    env.calls.clear()

    with pytest.raises(ConflictError) as error:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "un altre text",
            client_message_id=key,
            author_name=None,
        )

    assert error.value.code == "CHAT_IDEMPOTENCY_CONFLICT"
    assert env.messages == [first]
    assert env.published == []
    assert env.calls == ["event", "subscription", "room", "find"]


async def test_tg654_the_same_key_in_another_room_is_an_idempotency_conflict(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: mateixa clau i mateix text, pero el missatge desat es d'una altra sala
    key = uuid.uuid4()
    elsewhere = _stored(env, room_id=uuid.uuid7(), client_message_id=key)
    env.messages.append(elsewhere)

    with pytest.raises(ConflictError) as error:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )

    assert error.value.code == "CHAT_IDEMPOTENCY_CONFLICT"
    assert env.messages == [elsewhere]
    assert env.published == []
    assert "save" not in env.calls


async def test_tg654_the_same_key_of_another_author_is_not_a_duplicate(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: la unicitat es per (autor, clau)
    key = uuid.uuid4()
    env.messages.append(
        _stored(
            env, author=ChatAuthor(id=uuid.uuid7(), name=None), client_message_id=key
        )
    )

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert message.author.id == env.user
    assert len(env.messages) == 2
    assert env.calls[-2:] == ["rate", "save"]


async def test_tg654_an_invalid_text_is_rejected_before_looking_up_the_key(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: la validacio del text segueix abans de qualsevol cerca
    with pytest.raises(ValidationError):
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "  ",
            client_message_id=uuid.uuid4(),
            author_name=None,
        )

    assert env.calls == ["event", "subscription", "room"]


def test_tg654_idempotency_conflict_is_http_409_and_a_known_realtime_code() -> None:
    # TG-654: 409 a REST i al frame d'error del WebSocket (codi conegut)
    from app.application.realtime.errors import error_frame, is_known
    from app.infrastructure.api.error_handlers import resolve_status

    assert resolve_status(ConflictError("CHAT_IDEMPOTENCY_CONFLICT")) == 409
    assert is_known("CHAT_IDEMPOTENCY_CONFLICT")
    frame = error_frame("CHAT_IDEMPOTENCY_CONFLICT", "conflict", correlation_id="c-1")
    assert frame.payload["status"] == 409
    assert frame.payload["code"] == "CHAT_IDEMPOTENCY_CONFLICT"


async def test_tg654_the_published_frame_does_not_carry_the_client_message_id(
    publisher: ApprovedMessagePublisher, env: ChatFakes
) -> None:
    # TG-654: els receptors dedupliquen per id; la clau del client no es difon
    # TG-81 (#711): ni l'ocultacio (el difon el worker); l'estat si (#712)
    message = _approved(env)

    await publisher.publish(message.id)

    payload = json.loads(env.published[0])["frame"]["payload"]
    assert "client_message_id" not in payload
    assert set(payload) == {
        "id",
        "room_id",
        "author",
        "text",
        "sent_at",
        "moderation_status",
    }


async def test_tg654_when_a_concurrent_retry_wins_its_message_is_returned(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-654: add_message retorna el desat; si ha perdut la cursa no es el construit
    # TG-81 (#711): no es publica (encara no es aprovat)
    key = uuid.uuid4()
    winner = _stored(env, client_message_id=key, sent_at=datetime.now(UTC))
    env.race_winner = winner

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        origin="conn-9",
        author_name=None,
    )

    assert message == winner
    assert message.sent_at == winner.sent_at
    assert env.published == []
    assert env.calls[-1] == "save"


# --- TG-654: cursa i limit de republicacio -------------------------------------


def test_tg654_the_republish_cooldown_is_10_seconds() -> None:
    from app.application.chat.chat_service import REPUBLISH_COOLDOWN_SECONDS

    assert REPUBLISH_COOLDOWN_SECONDS == 10


@pytest.mark.parametrize(
    "overrides",
    [{"text": "un altre text"}, {"room_id": uuid.uuid7()}],
    ids=["other-text", "other-room"],
)
async def test_tg654_a_race_winner_with_another_text_or_room_is_a_conflict(
    service: ChatService, env: ChatFakes, overrides: dict[str, object]
) -> None:
    # TG-654: add_message torna un guanyador que no es el que s'ha enviat: conflicte
    key = uuid.uuid4()
    winner = _stored(env, client_message_id=key, **overrides)
    env.race_winner = winner

    with pytest.raises(ConflictError) as error:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )

    assert error.value.code == "CHAT_IDEMPOTENCY_CONFLICT"
    assert env.published == []
    assert "publish" not in env.calls
    assert "mark" not in env.calls


async def test_tg654_a_race_winner_with_the_same_text_and_room_is_returned_unmarked(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-81 (#711): ni es publica ni es marca: el difon el worker en aprovar-lo
    key = uuid.uuid4()
    winner = _stored(env, client_message_id=key)
    env.race_winner = winner

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert message == winner
    assert env.calls[-1] == "save"
    assert env.published == []
    assert env.recent == set()


async def test_tg654_a_successful_publish_marks_the_message_as_published(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-81 (#711): the publish at send is the one of the retry of an approved one
    key = _approved(env).client_message_id

    await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert len(env.published) == 1
    assert env.recent == {(env.user, key)}


async def test_tg654_a_failure_marking_is_ignored_because_the_publish_went_out(
    service: ChatService, env: ChatFakes
) -> None:
    stored = _approved(env)
    env.fail_mark = True

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=stored.client_message_id,
        author_name=None,
    )

    assert message == stored
    assert env.messages == [stored]
    assert len(env.published) == 1
    assert env.calls[-2:] == ["publish", "mark"]


async def test_tg654_a_failed_publish_is_not_marked_and_the_retry_publishes_again(
    service: ChatService, env: ChatFakes
) -> None:
    stored = _approved(env)
    key = stored.client_message_id
    env.fail_publish = True
    with pytest.raises(ExternalServiceError):
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )
    assert env.recent == set()
    env.fail_publish = False
    env.calls.clear()

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        author_name=None,
    )

    assert env.calls == [
        "event",
        "subscription",
        "room",
        "find",
        "recent",
        "publish",
        "mark",
    ]
    assert len(env.messages) == 1
    assert env.messages == [message] == [stored]
    assert len(env.published) == 1


async def test_tg654_an_identical_retry_inside_the_cooldown_does_not_publish(
    service: ChatService, env: ChatFakes
) -> None:
    first = _approved(env)
    key = first.client_message_id
    env.recent.add((env.user, key))  # published less than the cooldown ago

    second = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=key,
        origin="conn-2",
        author_name=None,
    )

    assert second == first
    assert env.calls == ["event", "subscription", "room", "find", "recent"]
    assert env.published == []


async def test_tg654_a_failure_asking_the_guard_is_pubsub_unavailable(
    service: ChatService, env: ChatFakes
) -> None:
    key = _approved(env).client_message_id
    env.fail_recent = True

    with pytest.raises(ExternalServiceError) as error:
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )

    assert error.value.code == "PUBSUB_UNAVAILABLE"
    assert env.published == []


# --- TG-64 / TG-469: l'autor del missatge porta el nom del perfil ----------------


async def test_tg469_send_message_builds_the_author_from_the_profile_name(
    service: ChatService, env: ChatFakes
) -> None:
    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=uuid.uuid4(),
        author_name="Ada",
    )

    assert message.author == ChatAuthor(id=env.user, name="Ada")
    assert env.messages == [message]


async def test_tg469_send_message_without_profile_name_has_a_null_name(
    service: ChatService, env: ChatFakes
) -> None:
    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=uuid.uuid4(),
        author_name=None,
    )

    assert message.author == ChatAuthor(id=env.user, name=None)


async def test_tg469_the_published_frame_carries_the_author_id_and_name(
    publisher: ApprovedMessagePublisher, env: ChatFakes
) -> None:
    # TG-81 (#711): the frame is published by the worker once approved
    message = _approved(env, author=ChatAuthor(id=env.user, name="Ada"))

    await publisher.publish(message.id)

    payload = json.loads(env.published[0])["frame"]["payload"]
    assert payload["author"] == {"id": str(env.user), "name": "Ada"}
    assert "author_id" not in payload


# --- TG-81 task 5/8 (#711): fanned out when the worker approves it --------------


@pytest.mark.parametrize(
    "status", [ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]
)
async def test_tg81_t5_a_retry_of_a_message_not_yet_approved_is_not_published(
    service: ChatService, env: ChatFakes, status: ModerationStatus
) -> None:
    # TG-81 (#711): un reintent d'un missatge pendent o en revisio es retorna tal
    # qual, sense publicar-lo ni consultar el guard (fora del cooldown i tot)
    stored = _stored(env, moderation_status=status)
    env.messages.append(stored)
    env.fail_recent = True  # asking the guard would fail the send

    retried = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=stored.client_message_id,
        origin="conn-1",
        author_name=None,
    )

    assert retried == stored
    assert env.calls == ["event", "subscription", "room", "find"]
    assert env.published == []
    assert env.recent == set()


async def test_tg81_t5_a_retry_of_an_approved_message_is_published_as_before(
    service: ChatService, env: ChatFakes
) -> None:
    # TG-81 (#711): aprovat, visible i fora del cooldown: es republica i es marca
    stored = _approved(env)

    retried = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=stored.client_message_id,
        origin="conn-3",
        author_name=None,
    )

    assert retried == stored
    assert env.calls[-3:] == ["recent", "publish", "mark"]
    assert env.channels == [f"room:chat:event:{env.event}"]
    assert json.loads(env.published[0]) == {
        "from": "conn-3",
        "frame": {
            "type": "message",
            "room": f"chat:event:{env.event}",
            "payload": {
                **stored.model_dump(
                    mode="json", exclude={"client_message_id", "hidden", "image_path"}
                ),
                "moderation_status": "approved",
            },
            "id": None,
        },
    }
    assert env.recent == {(env.user, stored.client_message_id)}


@pytest.mark.parametrize("kind", ["event", "outing"])
async def test_tg81_t5_the_publisher_fans_out_an_approved_message_without_origin(
    publisher: ApprovedMessagePublisher, env: ChatFakes, kind: str
) -> None:
    # TG-81 (#711): el mateix sobre que publicava l'enviament, amb "from" None
    # (ningu no el filtra: tambe el rep la sessio de l'autor)
    if kind == "event":
        room, message = f"chat:event:{env.event}", _approved(env)
    else:
        room = f"chat:outing:{env.outing}"
        message = _approved(env, room_id=env.outing_room.id)

    await publisher.publish(message.id)

    assert env.approved_lookups == [message.id]
    assert env.calls == ["find_approved", "publish", "members"]
    assert env.channels == [f"room:{room}"]
    assert [json.loads(published) for published in env.published] == [
        {
            "from": None,
            "frame": {
                "type": "message",
                "room": room,
                "payload": {
                    **message.model_dump(
                        mode="json",
                        exclude={"client_message_id", "hidden", "image_path"},
                    ),
                    "moderation_status": "approved",
                },
                "id": None,
            },
        }
    ]


async def test_tg81_t5_the_publisher_does_not_touch_the_republish_guard(
    publisher: ApprovedMessagePublisher, env: ChatFakes
) -> None:
    # TG-81 (#711): no marca ni consulta el guard (el guard es de l'enviament)
    message = _approved(env)
    env.fail_recent = env.fail_mark = True

    await publisher.publish(message.id)

    assert "recent" not in env.calls
    assert "mark" not in env.calls
    assert len(env.published) == 1


@pytest.mark.parametrize(
    "case", ["unknown", "pending", "in_review", "hidden", "hidden-outing"]
)
async def test_tg81_t5_the_publisher_publishes_nothing_when_it_is_not_approved(
    publisher: ApprovedMessagePublisher, env: ChatFakes, case: str
) -> None:
    # TG-81 (#711): find_approved no el troba (o ja no ho es): res a difondre
    if case == "unknown":
        message_id = uuid.uuid7()
    elif case == "hidden-outing":
        env.outing_hidden = True
        message_id = _approved(env, room_id=env.outing_room.id).id
    elif case == "hidden":
        message_id = _approved(env, hidden=True).id
    else:
        stored = _stored(env, moderation_status=ModerationStatus(case))
        env.messages.append(stored)
        message_id = stored.id

    await publisher.publish(message_id)

    assert env.approved_lookups == [message_id]
    assert env.calls == ["find_approved"]
    assert env.published == []


async def test_tg81_t5_a_pubsub_failure_of_the_publisher_is_pubsub_unavailable(
    publisher: ApprovedMessagePublisher, env: ChatFakes
) -> None:
    # TG-81 (#711): codi estable; el worker el registra i completa l'element
    message = _approved(env)
    env.fail_publish = True

    with pytest.raises(ExternalServiceError) as error:
        await publisher.publish(message.id)

    assert error.value.code == "PUBSUB_UNAVAILABLE"
    assert isinstance(error.value.__cause__, ExternalServiceError)
    assert env.messages == [message]


# --- TG-81 (#712): the frame ``message`` carries the moderation status ----------


async def test_tg81_ws_the_frame_of_the_publisher_carries_the_approved_status(
    publisher: ApprovedMessagePublisher, env: ChatFakes
) -> None:
    # explicit in the payload: the dump of the domain excludes the status
    message = _approved(env)

    await publisher.publish(message.id)

    payload = json.loads(env.published[0])["frame"]["payload"]
    assert payload["moderation_status"] == "approved"
    assert payload == {
        **message.model_dump(
            mode="json", exclude={"client_message_id", "hidden", "image_path"}
        ),
        "moderation_status": "approved",
    }


async def test_tg81_ws_the_frame_of_a_republished_retry_carries_the_approved_status(
    service: ChatService, env: ChatFakes
) -> None:
    message = _approved(env)

    await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=message.client_message_id,
        origin="conn-1",
        author_name=None,
    )

    [published] = env.published
    payload = json.loads(published)["frame"]["payload"]
    assert payload["moderation_status"] == "approved"
    assert "client_message_id" not in payload
    assert "hidden" not in payload


# --- TG-862: the achievements hear of a message sent -------------------------------


async def test_tg862_a_message_sent_is_told_to_the_achievements_once(
    env: ChatFakes,
) -> None:
    tracker = FakeActivityTracker()
    service = ChatService(
        env, env, env, env, env, outing_participants=env, tracker=tracker
    )
    key = uuid.uuid4()

    for _ in range(2):  # a retry with the same key stores nothing new
        await service.send_message(
            env.user,
            RoomTarget.event(env.event),
            "hola",
            client_message_id=key,
            author_name=None,
        )

    assert tracker.done_calls == [(env.user, "message_sent")]


async def test_tg862_a_message_is_stored_even_if_the_achievements_fail(
    env: ChatFakes,
) -> None:
    tracker = FakeActivityTracker(ExternalServiceError("DATABASE_UNAVAILABLE"))
    service = ChatService(
        env, env, env, env, env, outing_participants=env, tracker=tracker
    )

    message = await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        "hola",
        client_message_id=uuid.uuid4(),
        author_name=None,
    )

    assert env.messages == [message]


# --- TG-865: each member hears that the room has a new message -------------------


@pytest.mark.parametrize("kind", ["event", "outing"])
async def test_tg865_each_member_hears_the_activity_of_the_room_after_the_message(
    publisher: ApprovedMessagePublisher, env: ChatFakes, kind: str
) -> None:
    if kind == "event":
        target, message = RoomTarget.event(env.event), _approved(env)
    else:
        target = RoomTarget.outing(env.outing)
        message = _approved(env, room_id=env.outing_room.id)
    other = uuid.uuid7()
    env.members = {target: [env.user, other]}

    await publisher.publish(message.id)

    assert env.channels == [
        f"room:{target.room_name}",
        f"direct-user:{env.user}",
        f"direct-user:{other}",
    ]
    # Only which room it is: the text stays in the room and in the REST list.
    # Without ``room`` in the frame, which is what makes it a private one.
    assert [json.loads(published) for published in env.published[1:]] == [
        {
            "from": None,
            "frame": {
                "type": "chat.activity",
                "payload": {"room": target.room_name},
            },
        }
    ] * 2


async def test_tg865_a_message_that_is_not_approved_is_no_activity(
    publisher: ApprovedMessagePublisher, env: ChatFakes
) -> None:
    env.members = {RoomTarget.event(env.event): [env.user]}

    await publisher.publish(uuid.uuid7())

    assert env.calls == ["find_approved"]


@pytest.mark.parametrize("failure", ["members", "publish"])
async def test_tg865_a_failure_of_the_activity_is_logged_and_the_message_is_out(
    publisher: ApprovedMessagePublisher,
    env: ChatFakes,
    caplog: pytest.LogCaptureFixture,
    failure: str,
) -> None:
    # Best effort: the list is read again when it is opened or reconnects
    target, message = RoomTarget.event(env.event), _approved(env)
    env.members = {target: [env.user, uuid.uuid7()]}
    if failure == "members":
        env.fail_members = True
    else:
        env.fail_channels = {f"direct-user:{env.user}"}

    await publisher.publish(message.id)

    assert env.channels == [f"room:{target.room_name}"]
    [record] = caplog.records
    assert record.levelname == "WARNING"
    assert message.text not in record.getMessage()
