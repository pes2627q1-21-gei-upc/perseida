"""SqlChatRepository saves and reads the moderation status (TG-81, tasks 2/8, 3/8).

Criteria 6 and 8 of the US: a new message is stored ``pending`` unless the domain says
otherwise, and the status written is the one read back (by add, by client id and by
page). Same fixtures as ``test_chat_repository`` (real PostgreSQL, own rows only).

Task 3/8 (#709): ``add_message`` queues the new message for moderation in the same
transaction (``('chat_message', id, 1)``: a message is never edited); an idempotent
retry and a failed insert queue nothing. ``conftest.py`` removes the queued rows.
"""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import Insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.domain.chat.models import ChatMessage
from app.domain.chat.ports import ChatRepository
from app.domain.moderation.models import ContentKind
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.chat import repository as chat_repository
from app.infrastructure.persistence.moderation_queue import enqueue_statement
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
STORED_MESSAGES = text("SELECT count(*) FROM chat_messages WHERE id = :id")
QUEUE_VERSION_CHECK = "ck_moderation_queue_version"
QUEUED_FOR = text(
    "SELECT content_type, content_id, version FROM moderation_queue"
    " WHERE content_id = :id ORDER BY id"
)


async def _queued(
    database: AsyncEngine, content_id: uuid.UUID
) -> list[tuple[str, uuid.UUID, int]]:
    async with database.connect() as connection:
        rows = await connection.execute(QUEUED_FOR, {"id": content_id})
    return [(row[0], row[1], row[2]) for row in rows]


async def _stored_messages(database: AsyncEngine, message_id: uuid.UUID) -> int:
    async with database.connect() as connection:
        return int(await connection.scalar(STORED_MESSAGES, {"id": message_id}) or 0)


def _invalid_enqueue(kind: ContentKind, content_id: uuid.UUID, version: int) -> Insert:
    # Version 0 breaks the CHECK of moderation_queue: a real failure of the queue
    # insert, inside the transaction of the message.
    return enqueue_statement(kind, content_id, 0)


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
    page = await repo.page(room.id, None, 50, author.id)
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

    page = await repo.page(room.id, None, 50, author.id)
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

    page = await repo.page(room.id, None, 50, author.id)

    assert [m.moderation_status for m in page.messages] == [status]


async def test_tg81_t3_a_new_chat_message_is_queued_for_moderation(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message = _message(room, author, NOW)

    await repo.add_message(message)

    assert await _queued(engine, message.id) == [("chat_message", message.id, 1)]


async def test_tg81_t3_an_idempotent_retry_does_not_queue_the_message_again(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    first = _message(room, author, NOW)
    await repo.add_message(first)
    # Same author and key, new id: the insert hits ON CONFLICT and stores nothing.
    retry = _message(room, author, NOW, client_message_id=first.client_message_id)

    stored = await repo.add_message(retry)

    assert stored.id == first.id
    assert await _queued(engine, first.id) == [("chat_message", first.id, 1)]
    assert await _queued(engine, retry.id) == []


async def test_tg81_t3_a_message_to_a_missing_room_queues_nothing(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    # Guard: the queue row goes in the transaction of the message, so a failed
    # insert (room FK) leaves no orphan in the queue.
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message = _message(room, author, NOW).model_copy(update={"room_id": uuid.uuid7()})

    with pytest.raises(NotFoundError):
        await repo.add_message(message)

    assert await _queued(engine, message.id) == []


async def test_tg81_t3_a_failed_queue_insert_rolls_the_chat_message_back(
    repo: ChatRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Guard: message and queue row share one transaction, so if the queue insert
    # fails the message is not stored either (no content left out of moderation).
    author = await _user(sessions)
    room = await _room_with(repo, sessions)
    message = _message(room, author, NOW)
    monkeypatch.setattr(chat_repository, "enqueue_statement", _invalid_enqueue)

    with pytest.raises(IntegrityError) as exc_info:
        await repo.add_message(message)

    assert QUEUE_VERSION_CHECK in str(exc_info.value.orig)
    assert await _stored_messages(engine, message.id) == 0
    assert await _queued(engine, message.id) == []
