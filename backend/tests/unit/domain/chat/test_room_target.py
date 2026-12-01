"""Rooms of the chat generalised to events and outings (TG-668, PR 4).

Contract of the domain: a ``RoomTarget`` names what a room hangs from (kind +
id) and a ``ChatRoom`` hangs from exactly one event or one outing. Its WebSocket
room is ``chat:event:<id>`` or ``chat:outing:<id>`` (ADR-0030).
"""

import re
import uuid
from datetime import UTC, datetime

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.domain.chat.models import ChatRoom, ChatRoomSummary, RoomTarget
from app.domain.realtime.models import (
    CHAT_OUTING_ROOM_PREFIX,
    ROOM_MAX_LENGTH,
    ROOM_PATTERN,
    chat_event_room,
    chat_outing_room,
)

EVENT_ID = uuid.uuid7()
OUTING_ID = uuid.uuid7()


def test_tg668_an_event_target_has_the_kind_event_and_the_id() -> None:
    target = RoomTarget.event(EVENT_ID)

    assert (target.kind, target.ref_id) == ("event", EVENT_ID)


def test_tg668_an_outing_target_has_the_kind_outing_and_the_id() -> None:
    target = RoomTarget.outing(OUTING_ID)

    assert (target.kind, target.ref_id) == ("outing", OUTING_ID)


def test_tg668_targets_are_values_usable_as_dictionary_keys() -> None:
    assert RoomTarget.event(EVENT_ID) == RoomTarget.event(EVENT_ID)
    assert hash(RoomTarget.event(EVENT_ID)) == hash(RoomTarget.event(EVENT_ID))
    # the same UUID as an event and as an outing are two different rooms
    assert RoomTarget.event(EVENT_ID) != RoomTarget.outing(EVENT_ID)


def test_tg668_a_target_is_frozen() -> None:
    target = RoomTarget.event(EVENT_ID)

    with pytest.raises(PydanticValidationError):
        target.ref_id = OUTING_ID  # type: ignore[misc]


def test_tg668_a_target_of_another_kind_does_not_exist() -> None:
    with pytest.raises(PydanticValidationError):
        RoomTarget(kind="group", ref_id=EVENT_ID)  # type: ignore[arg-type]


def test_tg668_the_websocket_room_of_a_target_is_derived_from_its_kind() -> None:
    assert RoomTarget.event(EVENT_ID).room_name == f"chat:event:{EVENT_ID}"
    assert RoomTarget.outing(OUTING_ID).room_name == f"chat:outing:{OUTING_ID}"


def test_tg668_the_room_names_match_the_helpers_of_the_realtime_domain() -> None:
    assert chat_outing_room(OUTING_ID) == f"chat:outing:{OUTING_ID}"
    assert CHAT_OUTING_ROOM_PREFIX == "chat:outing:"
    assert RoomTarget.event(EVENT_ID).room_name == chat_event_room(EVENT_ID)
    assert RoomTarget.outing(OUTING_ID).room_name == chat_outing_room(OUTING_ID)


def test_tg668_the_room_of_an_outing_is_a_valid_room_of_the_protocol() -> None:
    # Frame.room has a pattern and a maximum length: a longer name is rejected.
    name = chat_outing_room(OUTING_ID)

    assert re.fullmatch(ROOM_PATTERN, name)
    assert len(name) <= ROOM_MAX_LENGTH


# --- ChatRoom ------------------------------------------------------------------


def test_tg668_creating_the_room_of_an_event_sets_event_id_and_no_outing() -> None:
    room = ChatRoom.create(target=RoomTarget.event(EVENT_ID))

    assert room.event_id == EVENT_ID
    assert room.outing_id is None
    assert room.kind == "event"
    assert room.target == RoomTarget.event(EVENT_ID)


def test_tg668_creating_the_room_of_an_outing_sets_outing_id_and_no_event() -> None:
    room = ChatRoom.create(target=RoomTarget.outing(OUTING_ID))

    assert room.outing_id == OUTING_ID
    assert room.event_id is None
    assert room.kind == "outing"
    assert room.target == RoomTarget.outing(OUTING_ID)


def test_tg668_a_new_room_has_a_uuid_v7_and_a_utc_creation_instant() -> None:
    before = datetime.now(UTC)
    room = ChatRoom.create(target=RoomTarget.outing(OUTING_ID))
    after = datetime.now(UTC)

    assert room.id.version == 7
    assert before <= room.created_at <= after


@pytest.mark.parametrize(
    ("event_id", "outing_id"),
    [(None, None), (EVENT_ID, OUTING_ID)],
    ids=["none", "both"],
)
def test_tg668_a_room_hangs_from_exactly_one_event_or_outing(
    event_id: uuid.UUID | None, outing_id: uuid.UUID | None
) -> None:
    with pytest.raises(PydanticValidationError):
        ChatRoom(
            id=uuid.uuid7(),
            event_id=event_id,
            outing_id=outing_id,
            created_at=datetime.now(UTC),
        )


def test_tg668_a_room_is_frozen() -> None:
    room = ChatRoom.create(target=RoomTarget.outing(OUTING_ID))

    with pytest.raises(PydanticValidationError):
        room.outing_id = uuid.uuid7()  # type: ignore[misc]


def test_tg668_the_summary_of_a_list_can_hold_a_room_of_either_kind() -> None:
    for target in (RoomTarget.event(EVENT_ID), RoomTarget.outing(OUTING_ID)):
        summary = ChatRoomSummary(room=ChatRoom.create(target=target))

        assert summary.room.target == target
        assert summary.last_message is None
