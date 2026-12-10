"""SqlChatRepository saves and reads the moderation status (TG-81, task 2/8).

Criteria 6 and 8 of the US: a new message is stored ``pending`` unless the domain says
otherwise, and the status written is the one read back (by add, by client id and by
page). Same fixtures as ``test_chat_repository`` (real PostgreSQL, own rows only).
"""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.domain.chat.models import ChatMessage
from app.domain.chat.ports import ChatRepository
from app.domain.shared.moderation import ModerationStatus
from tests.integration.chat.test_chat_repository import (  # noqa: F401
    NOW,
    _event,
    _message,
    _preexisting_data_is_kept,
    _room_with,
    _schema_at_head,
    _user,
    engine,
    repo,
    sessions,
)

STORED_STATUS = text("SELECT moderation_status FROM chat_messages WHERE id = :id")
INSERT_WITH_STATUS = text(
    "INSERT INTO chat_messages"
    " (id, room_id, author_id, text, sent_at, client_message_id, moderation_status)"
    " VALUES (:id, :room, :author, 'Hola', :sent_at, gen_random_uuid(), :status)"
)
EXPLICIT = (ModerationStatus.APPROVED, ModerationStatus.IN_REVIEW)


async def _stored_status(database: AsyncEngine, message_id: uuid.UUID) -> str | None:
    async with database.connect() as connection:
        value = await connection.scalar(STORED_STATUS, {"id": message_id})
    return None if value is None else str(value)


async def test_tg81_c6_new_chat_message_is_stored_pending_by_default(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message = _message(room, author, NOW)
    assert message.moderation_status is ModerationStatus.PENDING

    saved = await repo.add_message(message)

    assert saved.moderation_status is ModerationStatus.PENDING
    assert await _stored_status(engine, message.id) == "pending"
    page = await repo.page(room.id, None, 50)
    assert [m.moderation_status for m in page.messages] == [ModerationStatus.PENDING]


@pytest.mark.parametrize("status", EXPLICIT)
async def test_tg81_c8_chat_message_with_explicit_status_is_stored_with_it(
    status: ModerationStatus,
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message = _message(room, author, NOW).model_copy(
        update={"moderation_status": status}
    )

    saved = await repo.add_message(message)

    assert await _stored_status(engine, message.id) == status.value
    assert saved.moderation_status is status


@pytest.mark.parametrize("status", EXPLICIT)
async def test_tg81_c8_chat_message_status_round_trips_by_page_and_client_id(
    status: ModerationStatus,
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message = _message(room, author, NOW).model_copy(
        update={"moderation_status": status}
    )
    await repo.add_message(message)

    page = await repo.page(room.id, None, 50)
    found = await repo.find_by_client_id(author.id, message.client_message_id)

    assert [m.moderation_status for m in page.messages] == [status]
    assert found is not None
    assert found.moderation_status is status


@pytest.mark.parametrize("status", ModerationStatus)
async def test_tg81_c8_chat_page_reads_the_status_stored_in_the_row(
    status: ModerationStatus,
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message: ChatMessage = _message(room, author, NOW)
    async with engine.begin() as connection:
        await connection.execute(
            INSERT_WITH_STATUS,
            {
                "id": message.id,
                "room": room.id,
                "author": author.id,
                "sent_at": NOW,
                "status": status.value,
            },
        )

    page = await repo.page(room.id, None, 50)

    assert [m.moderation_status for m in page.messages] == [status]
