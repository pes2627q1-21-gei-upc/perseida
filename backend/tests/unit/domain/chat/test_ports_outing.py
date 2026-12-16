"""Ports of the chat for the rooms of outings (TG-668, PR 4)."""

import uuid

from app.domain.chat.models import RoomTarget
from app.domain.chat.ports import ChatRepository, OutingParticipation
from app.domain.outings.ports import OutingParticipants
from tests.fakes.outings import FakeOutingParticipants
from tests.unit.domain.chat.fakes import InMemoryChatRepository

OUTING_ID = uuid.uuid7()


async def test_tg668_the_same_room_is_returned_for_an_outing() -> None:
    repository: ChatRepository = InMemoryChatRepository()

    first = await repository.get_or_create_room(RoomTarget.outing(OUTING_ID))
    second = await repository.get_or_create_room(RoomTarget.outing(OUTING_ID))

    assert first == second
    assert first.outing_id == OUTING_ID
    assert first.event_id is None


async def test_tg668_the_rooms_of_an_event_and_an_outing_are_different() -> None:
    repository: ChatRepository = InMemoryChatRepository()

    of_event = await repository.get_or_create_room(RoomTarget.event(OUTING_ID))
    of_outing = await repository.get_or_create_room(RoomTarget.outing(OUTING_ID))

    assert of_event.id != of_outing.id


async def test_tg668_the_participants_port_of_the_outings_serves_the_chat() -> None:
    # ChatService only needs ``is_participant``; the participants port of the
    # outings (and its fake) satisfy the narrow port of the chat as they are.
    participants = FakeOutingParticipants()
    chat_view: OutingParticipation = participants
    full_view: OutingParticipants = participants

    assert await chat_view.is_participant(uuid.uuid7(), OUTING_ID) is False
    assert full_view is participants
