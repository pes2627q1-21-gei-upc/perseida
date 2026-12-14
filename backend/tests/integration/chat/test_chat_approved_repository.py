"""SqlChatRepository.find_approved against PostgreSQL (TG-81, task 5/8, #711).

The moderation worker fans out a chat message once it approves it: it reads it
back with ``find_approved(message_id) -> (ChatMessage, RoomTarget) | None``. It is
found only if it exists, is ``approved`` and is not hidden (TG-740), and, in the
room of an outing, only if the outing is not hidden either. The target is the
one of its room (event or outing), so the publisher knows the channel.

Same fixtures as ``test_chat_outing_repository`` (real PostgreSQL, each test
removes its own rows; ``conftest.py`` removes the queued ones).
"""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.domain.chat.models import ChatMessage, ChatRoom, RoomTarget
from app.domain.chat.ports import ChatRepository
from app.domain.shared.moderation import ModerationStatus
from tests.integration.chat.test_chat_outing_repository import (  # noqa: F401
    NOW,
    _event,
    _hide,
    _join,
    _message,
    _outing,
    _preexisting_data_is_kept,
    _schema_at_head,
    _subscribe,
    _user,
    engine,
    repo,
    sessions,
)

HIDE_MESSAGE = text("UPDATE chat_messages SET hidden_at = now() WHERE id = :id")


async def _stored(
    repo: ChatRepository,  # noqa: F811
    room: ChatRoom,
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    status: ModerationStatus,
) -> ChatMessage:
    author = await _user(sessions)
    message = _message(room, author, NOW, "missatge sintetic").model_copy(
        update={"moderation_status": status}
    )
    return await repo.add_message(message)


async def _event_room(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> tuple[ChatRoom, RoomTarget]:
    target = RoomTarget.event(await _event(sessions))
    return await repo.get_or_create_room(target), target


async def test_tg81_t5_an_approved_message_of_an_event_is_found_with_its_target(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    room, target = await _event_room(repo, sessions)
    stored = await _stored(repo, room, sessions, ModerationStatus.APPROVED)

    found = await repo.find_approved(stored.id)

    assert found is not None
    message, found_target = found
    assert found_target == target
    assert message == stored
    assert message.author.name == "Ada"
    assert message.moderation_status is ModerationStatus.APPROVED
    assert message.hidden is False


async def test_tg81_t5_an_approved_message_of_an_outing_is_found_with_its_target(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    outing = await _outing(sessions, await _user(sessions))
    target = RoomTarget.outing(outing.id)
    room = await repo.get_or_create_room(target)
    stored = await _stored(repo, room, sessions, ModerationStatus.APPROVED)

    found = await repo.find_approved(stored.id)

    assert found == (stored, target)


@pytest.mark.parametrize(
    "status", [ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]
)
async def test_tg81_t5_a_message_not_approved_is_not_found(
    status: ModerationStatus,
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    room, _ = await _event_room(repo, sessions)
    stored = await _stored(repo, room, sessions, status)

    assert await repo.find_approved(stored.id) is None


async def test_tg81_t5_a_hidden_approved_message_is_not_found(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    # TG-740: an approved message hidden later is never fanned out
    room, _ = await _event_room(repo, sessions)
    stored = await _stored(repo, room, sessions, ModerationStatus.APPROVED)
    async with engine.begin() as connection:
        await connection.execute(HIDE_MESSAGE, {"id": stored.id})

    assert await repo.find_approved(stored.id) is None


async def test_tg81_t5_an_approved_message_of_a_hidden_outing_is_not_found(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    # TG-740: a hidden outing is as if it did not exist, so is its chat
    outing = await _outing(sessions, await _user(sessions))
    room = await repo.get_or_create_room(RoomTarget.outing(outing.id))
    stored = await _stored(repo, room, sessions, ModerationStatus.APPROVED)
    await _hide(engine, outing)

    assert await repo.find_approved(stored.id) is None


async def test_tg81_t5_an_unknown_message_is_not_found(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    room, _ = await _event_room(repo, sessions)
    await _stored(repo, room, sessions, ModerationStatus.APPROVED)

    assert await repo.find_approved(uuid.uuid7()) is None


async def test_tg865_the_members_of_an_event_are_its_subscribers(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    ada, bob, outsider = [await _user(sessions) for _ in range(3)]
    event, another = await _event(sessions), await _event(sessions)
    await _subscribe(sessions, ada, event)
    await _subscribe(sessions, bob, event)
    await _subscribe(sessions, outsider, another)

    assert set(await repo.member_ids(RoomTarget.event(event))) == {ada.id, bob.id}


async def test_tg865_the_members_of_an_outing_are_its_participants(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    author, guest, outsider = [await _user(sessions) for _ in range(3)]
    outing = await _outing(sessions, author)
    await _outing(sessions, outsider)
    await _join(sessions, guest, outing)

    members = await repo.member_ids(RoomTarget.outing(outing.id))

    assert sorted(members) == sorted([author.id, guest.id])
