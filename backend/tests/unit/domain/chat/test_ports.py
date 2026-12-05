import uuid
from typing import get_type_hints

from app.domain.chat.models import ChatAuthor, ChatMessage, RoomTarget
from app.domain.chat.ports import (
    ChatRepository,
    EventSubscriptions,
)
from app.domain.moderation.models import Verdict
from app.domain.shared.ports import MessageModerator, SendRateLimiter
from tests.unit.domain.chat.fakes import (
    ApprovingModerator,
    CountingRateLimiter,
    InMemoryChatRepository,
    StaticSubscriptions,
)

USER_ID = uuid.uuid7()
AUTHOR = ChatAuthor(id=USER_ID, name=None)
EVENT_ID = uuid.uuid7()


async def test_the_same_room_is_returned_for_an_event() -> None:
    # TG-64 criteri 2: 0..1 sala per esdeveniment
    repository: ChatRepository = InMemoryChatRepository()

    first = await repository.get_or_create_room(RoomTarget.event(EVENT_ID))
    second = await repository.get_or_create_room(RoomTarget.event(EVENT_ID))

    assert first == second
    assert first.event_id == EVENT_ID


async def test_history_pages_are_newest_first_without_gaps_or_repeats() -> None:
    # TG-64 criteri 10: el cursor és exclusiu i ordre i cursor usen el mateix id
    repository: ChatRepository = InMemoryChatRepository()
    room = await repository.get_or_create_room(RoomTarget.event(EVENT_ID))
    sent = [
        ChatMessage.create(
            room_id=room.id,
            author=AUTHOR,
            text=f"missatge {n}",
            client_message_id=uuid.uuid4(),
        )
        for n in range(5)
    ]
    for message in sent:
        await repository.add_message(message)

    first = await repository.page(room.id, before=None, limit=2)
    assert first.next_cursor is not None
    second = await repository.page(room.id, before=first.next_cursor, limit=2)
    assert second.next_cursor is not None
    third = await repository.page(room.id, before=second.next_cursor, limit=2)

    seen = [*first.messages, *second.messages, *third.messages]
    assert [m.id for m in seen] == [m.id for m in reversed(sent)]
    assert third.next_cursor is None


async def test_an_empty_room_has_an_empty_history() -> None:
    repository: ChatRepository = InMemoryChatRepository()
    room = await repository.get_or_create_room(RoomTarget.event(EVENT_ID))

    page = await repository.page(room.id, before=None, limit=50)

    assert page.messages == []
    assert page.next_cursor is None


async def test_the_room_list_carries_the_latest_message() -> None:
    # TG-64 criteri 13
    repository: ChatRepository = InMemoryChatRepository()
    room = await repository.get_or_create_room(RoomTarget.event(EVENT_ID))
    older = ChatMessage.create(
        room_id=room.id,
        author=AUTHOR,
        text="primer",
        client_message_id=uuid.uuid4(),
    )
    newer = ChatMessage.create(
        room_id=room.id,
        author=AUTHOR,
        text="segon",
        client_message_id=uuid.uuid4(),
    )
    await repository.add_message(older)
    await repository.add_message(newer)

    summaries = await repository.list_rooms_of(USER_ID)

    assert [s.last_message for s in summaries] == [newer]


async def test_moderator_approves_everything() -> None:
    # TG-64 criteri 6
    moderator: MessageModerator = ApprovingModerator()

    assert await moderator.moderate("hola") is Verdict.ALLOW


def test_tg81_the_moderator_port_answers_with_a_verdict() -> None:
    # TG-81 criteri 9: allow o flagged, sense res del format HTTP del servei
    assert get_type_hints(MessageModerator.moderate)["return"] is Verdict


async def test_rate_limiter_refuses_after_the_limit() -> None:
    # TG-64 criteri 8
    limiter: SendRateLimiter = CountingRateLimiter(limit=2)

    assert [await limiter.hit(USER_ID) for _ in range(3)] == [True, True, False]


async def test_only_subscribed_users_are_subscribed() -> None:
    # TG-64 criteri 3
    subscriptions: EventSubscriptions = StaticSubscriptions((USER_ID, EVENT_ID))

    assert await subscriptions.is_subscribed(USER_ID, EVENT_ID) is True
    assert await subscriptions.is_subscribed(uuid.uuid7(), EVENT_ID) is False
