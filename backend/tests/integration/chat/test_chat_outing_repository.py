"""SqlChatRepository with the rooms of outings, PostgreSQL for real (TG-668, PR 4).

Contract of the repository (``ChatRepository`` port):

* ``require_target(RoomTarget)`` raises ``NotFoundError`` (``EVENT_NOT_FOUND`` or
  ``OUTING_NOT_FOUND`` by kind) when the event or the outing does not exist.
* ``get_or_create_room(RoomTarget) -> ChatRoom`` returns the room of the event or
  of the outing, creating it once (also with concurrent calls).
* ``list_rooms_of(user_id)`` lists in one query the rooms of the events the user
  is subscribed to AND the rooms of the outings she takes part in, newest last
  message first (rooms without messages last, newest room first), each with its
  latest message.
* A room of an outing goes (with its messages) when the outing is deleted.

Real commits; each test cleans only its own rows (outings before their authors:
``outings.author_id`` is RESTRICT).
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import TextClause, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.chat.models import (
    ChatAuthor,
    ChatMessage,
    ChatRoom,
    RoomTarget,
)
from app.domain.chat.ports import ChatRepository
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.models import EventSubscription
from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.models import Outing
from app.domain.shared.errors import NotFoundError
from app.domain.shared.location import Location
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.chat.repository import SqlChatRepository
from app.infrastructure.events.subscription_repository import (
    SqlEventSubscriptionRepository,
)
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.outings.participant_repository import (
    SqlOutingParticipantRepository,
)
from app.infrastructure.outings.repository import SqlOutingRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository
from tests.factories.events import make_event
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 11, 17, 21, 0, tzinfo=UTC)
PREFIX = "chat-outing-repo"
MONTSEC = Location(latitude=42.0517, longitude=0.7296)
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM chat_messages WHERE author_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM chat_rooms WHERE outing_id IN (SELECT id FROM outings WHERE"
        " author_id IN (SELECT id FROM users WHERE email LIKE :prefix))"
        " OR event_id IN"
        " (SELECT id FROM astronomical_events WHERE external_id LIKE :prefix)"
    ),
    text(
        "DELETE FROM outings WHERE author_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM event_subscriptions WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE :prefix"),
)
COUNT_ROOMS_OF_OUTING = text(
    "SELECT count(*) FROM chat_rooms WHERE outing_id = :outing"
)
COUNT_ROOMS = text("SELECT count(*) FROM chat_rooms")
COUNT_MESSAGES_OF_ROOM = text(
    "SELECT count(*) FROM chat_messages WHERE room_id = :room"
)

# TG-81 (#709): the queue row of a message, with the version of a message (1).
QUEUED_CHAT_MESSAGE = text(
    "SELECT count(*) FROM moderation_queue"
    " WHERE content_type = 'chat_message' AND content_id = :id AND version = 1"
)


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[3]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_schema_at_head: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%"})
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def repo(sessions: async_sessionmaker[AsyncSession]) -> ChatRepository:
    repository: ChatRepository = SqlChatRepository(sessions)
    return repository


async def _user(sessions: async_sessionmaker[AsyncSession]) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    return await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )


async def _outing(sessions: async_sessionmaker[AsyncSession], author: User) -> Outing:
    """An outing of ``author``, who takes part in it (as the service does)."""
    outing = Outing.create(
        author_id=author.id,
        title="Perseides al Montsec",
        description="",
        starts_at=NOW + timedelta(days=1),
        ends_at=NOW + timedelta(days=1, hours=3),
        location=MONTSEC,
        event_id=None,
        now=NOW,
    )
    await SqlOutingRepository(sessions).add(outing)
    await SqlOutingParticipantRepository(sessions).add(author.id, outing.id, NOW)
    return outing


async def _join(
    sessions: async_sessionmaker[AsyncSession], user: User, outing: Outing
) -> None:
    await SqlOutingParticipantRepository(sessions).add(user.id, outing.id, NOW)


async def _event(
    sessions: async_sessionmaker[AsyncSession],
) -> uuid.UUID:
    event = make_event(NOW + timedelta(days=1))
    async with sessions() as session:
        session.add(
            AstronomicalEventRow(
                id=event.id,
                source="catalog",
                external_id=f"{PREFIX}-{event.id}",
                title=event.title,
                summary=event.summary,
                category=event.category.value,
                starts_at=event.starts_at,
                ends_at=event.ends_at,
                latitude=None,
                longitude=None,
                source_url=event.source_url,
            )
        )
        await session.commit()
    return event.id


async def _subscribe(
    sessions: async_sessionmaker[AsyncSession], user: User, event_id: uuid.UUID
) -> None:
    event = make_event(NOW + timedelta(days=1)).model_copy(update={"id": event_id})
    await SqlEventSubscriptionRepository(sessions).add(
        EventSubscription.create(user.id, event, NOW)
    )


def _message(
    room: ChatRoom, author: User, sent_at: datetime, body: str = "Hola"
) -> ChatMessage:
    return ChatMessage(
        id=uuid.uuid7(),
        room_id=room.id,
        author=ChatAuthor(id=author.id, name=author.display_name),
        client_message_id=uuid.uuid4(),
        text=body,
        sent_at=sent_at,
    )


async def _count(
    engine: AsyncEngine, statement: TextClause, **params: uuid.UUID
) -> int:
    async with engine.connect() as connection:
        return int(await connection.scalar(statement, params) or 0)


async def test_tg668_r1_the_room_of_an_outing_is_the_same_each_time(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    outing = await _outing(sessions, await _user(sessions))

    first = await repo.get_or_create_room(RoomTarget.outing(outing.id))
    second = await repo.get_or_create_room(RoomTarget.outing(outing.id))

    assert first == second
    assert first.outing_id == outing.id
    assert first.event_id is None
    assert first.kind == "outing"
    assert await _count(engine, COUNT_ROOMS_OF_OUTING, outing=outing.id) == 1


async def test_tg668_r2_concurrent_requests_end_up_with_a_single_room(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    outing = await _outing(sessions, await _user(sessions))

    rooms = await asyncio.gather(
        *(repo.get_or_create_room(RoomTarget.outing(outing.id)) for _ in range(10))
    )

    assert len({room.id for room in rooms}) == 1
    assert await _count(engine, COUNT_ROOMS_OF_OUTING, outing=outing.id) == 1


async def test_tg668_r3_the_room_of_a_missing_outing_is_not_found_and_not_created(
    repo: ChatRepository, engine: AsyncEngine
) -> None:
    before = await _count(engine, COUNT_ROOMS)

    with pytest.raises(NotFoundError) as error:
        await repo.get_or_create_room(RoomTarget.outing(uuid.uuid7()))

    assert error.value.code == OUTING_NOT_FOUND
    assert await _count(engine, COUNT_ROOMS) == before


async def test_tg668_r4_require_target_checks_the_outing_without_creating_a_room(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    outing = await _outing(sessions, await _user(sessions))

    await repo.require_target(RoomTarget.outing(outing.id))
    with pytest.raises(NotFoundError) as error:
        await repo.require_target(RoomTarget.outing(uuid.uuid7()))

    assert error.value.code == OUTING_NOT_FOUND
    assert await _count(engine, COUNT_ROOMS_OF_OUTING, outing=outing.id) == 0


async def test_tg668_r5_the_kind_decides_which_table_is_checked(
    repo: ChatRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # The id of an outing is not an event (and the other way round): each kind
    # raises its own code.
    outing = await _outing(sessions, await _user(sessions))
    event_id = await _event(sessions)

    with pytest.raises(NotFoundError) as as_event:
        await repo.require_target(RoomTarget.event(outing.id))
    with pytest.raises(NotFoundError) as as_outing:
        await repo.require_target(RoomTarget.outing(event_id))

    assert as_event.value.code == EVENT_NOT_FOUND
    assert as_outing.value.code == OUTING_NOT_FOUND


async def test_tg668_r6_messages_of_an_outing_room_are_stored_and_paged_apart(
    repo: ChatRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    author = await _user(sessions)
    outing = await _outing(sessions, author)
    event_id = await _event(sessions)
    outing_room = await repo.get_or_create_room(RoomTarget.outing(outing.id))
    event_room = await repo.get_or_create_room(RoomTarget.event(event_id))
    older = _message(outing_room, author, NOW, "primer")
    newer = _message(outing_room, author, NOW + timedelta(seconds=1), "segon")
    for message in (older, newer, _message(event_room, author, NOW, "esdeveniment")):
        await repo.add_message(message)

    page = await repo.page(outing_room.id, None, 50, author.id)

    assert page.messages == [newer, older]
    assert page.next_cursor is None


async def test_tg668_r7_deleting_the_outing_deletes_its_room_and_messages(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    author = await _user(sessions)
    outing = await _outing(sessions, author)
    room = await repo.get_or_create_room(RoomTarget.outing(outing.id))
    await repo.add_message(_message(room, author, NOW))

    await SqlOutingRepository(sessions).delete(outing.id)

    assert await _count(engine, COUNT_ROOMS_OF_OUTING, outing=outing.id) == 0
    assert await _count(engine, COUNT_MESSAGES_OF_ROOM, room=room.id) == 0


async def test_tg668_r8_the_list_holds_event_and_outing_rooms_by_last_message(
    repo: ChatRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    me, other = await _user(sessions), await _user(sessions)
    event_id = await _event(sessions)
    await _subscribe(sessions, me, event_id)
    my_outing = await _outing(sessions, other)
    await _join(sessions, me, my_outing)
    silent_outing = await _outing(sessions, me)  # author: a participant too
    event_room = await repo.get_or_create_room(RoomTarget.event(event_id))
    outing_room = await repo.get_or_create_room(RoomTarget.outing(my_outing.id))
    silent_room = await repo.get_or_create_room(RoomTarget.outing(silent_outing.id))
    # Approved: the other's message is the last one I see only once approved
    # (TG-81, #711).
    event_last = _message(
        event_room, other, NOW + timedelta(minutes=1), "event"
    ).model_copy(update={"moderation_status": ModerationStatus.APPROVED})
    outing_last = _message(outing_room, me, NOW + timedelta(minutes=2), "outing")
    for message in (event_last, outing_last):
        await repo.add_message(message)

    summaries = await repo.list_rooms_of(me.id)

    assert [(s.room, s.last_message) for s in summaries] == [
        (outing_room, outing_last),
        (event_room, event_last),
        (silent_room, None),
    ]
    assert [s.room.kind for s in summaries] == ["outing", "event", "outing"]


async def test_tg668_r9_an_outing_room_is_listed_only_to_its_participants(
    repo: ChatRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    me, author = await _user(sessions), await _user(sessions)
    outing = await _outing(sessions, author)
    room = await repo.get_or_create_room(RoomTarget.outing(outing.id))

    assert await repo.list_rooms_of(me.id) == []  # she did not join
    await _join(sessions, me, outing)
    assert [s.room for s in await repo.list_rooms_of(me.id)] == [room]
    await SqlOutingParticipantRepository(sessions).remove(me.id, outing.id)
    assert await repo.list_rooms_of(me.id) == []  # left: gone from her list
    assert [s.room for s in await repo.list_rooms_of(author.id)] == [room]


async def test_tg668_r10_an_event_room_is_not_listed_by_participating_nor_vice_versa(
    repo: ChatRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    me = await _user(sessions)
    outing = await _outing(sessions, await _user(sessions))
    event_id = await _event(sessions)
    await repo.get_or_create_room(RoomTarget.outing(outing.id))
    await repo.get_or_create_room(RoomTarget.event(event_id))
    await _subscribe(sessions, me, event_id)  # subscribed to the event only

    kinds = [s.room.kind for s in await repo.list_rooms_of(me.id)]

    assert kinds == ["event"]


async def test_tg668_r11_without_messages_the_rooms_go_last_newest_room_first(
    repo: ChatRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    me = await _user(sessions)
    first_outing = await _outing(sessions, me)
    second_outing = await _outing(sessions, me)
    talking_outing = await _outing(sessions, me)
    first = await repo.get_or_create_room(RoomTarget.outing(first_outing.id))
    second = await repo.get_or_create_room(RoomTarget.outing(second_outing.id))
    talking = await repo.get_or_create_room(RoomTarget.outing(talking_outing.id))
    await repo.add_message(_message(talking, me, NOW))

    summaries = await repo.list_rooms_of(me.id)

    assert [s.room.id for s in summaries] == [talking.id, second.id, first.id]


async def _hide(engine: AsyncEngine, outing: Outing) -> None:
    async with engine.begin() as connection:
        await connection.execute(
            text("UPDATE outings SET hidden_at = now() WHERE id = :id"),
            {"id": outing.id},
        )


async def test_tg740_the_room_of_a_hidden_outing_is_not_found(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # TG-740 (review de la PR #234): una sortida ocultada es com si no existis,
    # tambe per al seu xat (ni obrir-lo, ni llegir-hi, ni escriure-hi)
    outing = await _outing(sessions, await _user(sessions))
    await repo.get_or_create_room(RoomTarget.outing(outing.id))
    await _hide(engine, outing)

    with pytest.raises(NotFoundError) as required:
        await repo.require_target(RoomTarget.outing(outing.id))
    with pytest.raises(NotFoundError) as opened:
        await repo.get_or_create_room(RoomTarget.outing(outing.id))

    assert required.value.code == opened.value.code == OUTING_NOT_FOUND


async def test_tg740_the_room_of_a_hidden_outing_is_not_listed(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    me = await _user(sessions)
    hidden, visible = await _outing(sessions, me), await _outing(sessions, me)
    hidden_room = await repo.get_or_create_room(RoomTarget.outing(hidden.id))
    visible_room = await repo.get_or_create_room(RoomTarget.outing(visible.id))
    await repo.add_message(_message(hidden_room, me, NOW))
    await _hide(engine, hidden)

    summaries = await repo.list_rooms_of(me.id)

    assert [s.room for s in summaries] == [visible_room]


async def test_tg81_t3_a_message_of_an_outing_room_is_queued_for_moderation(
    repo: ChatRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # TG-81 (#709): the room of an outing queues its messages like the one of an event
    author = await _user(sessions)
    room = await repo.get_or_create_room(
        RoomTarget.outing((await _outing(sessions, author)).id)
    )
    message = _message(room, author, NOW)

    await repo.add_message(message)

    assert await _count(engine, QUEUED_CHAT_MESSAGE, id=message.id) == 1
