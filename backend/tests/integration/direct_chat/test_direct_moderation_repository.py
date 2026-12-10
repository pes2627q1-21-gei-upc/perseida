"""SqlDirectMessageRepository saves and reads the moderation status (TG-81, 2/8, 3/8).

Criteria 6 and 8 of the US: a new message is stored ``pending`` unless the domain says
otherwise, and the status written is the one read back (by add, by client id and by
page). Same fixtures as ``test_direct_chat_repository`` (real PostgreSQL, own rows).

Task 3/8 (#709): ``add`` queues the new message for moderation in the transaction that
stores it and its outbox row (``('direct_message', id, 1)``: a message is never
edited); an idempotent retry and a blocked conversation queue nothing. ``conftest.py``
removes the queued rows.
"""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import Insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.application.shared.errors import ForbiddenError
from app.domain.direct_chat.errors import USER_BLOCKED
from app.domain.direct_chat.models import UserBlock
from app.domain.direct_chat.ports import (
    DirectConversationRepository,
    DirectMessageRepository,
    UserBlockRepository,
)
from app.domain.moderation.models import ContentKind
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.direct_chat import repository as direct_repository
from app.infrastructure.persistence.moderation_queue import enqueue_statement
from tests.integration.direct_chat.test_direct_chat_repository import (  # noqa: F401
    NOW,
    _message,
    _pair,
    blocks,
    conversations,
    engine,
    messages,
    sessions,
)

STORED_STATUS = text("SELECT moderation_status FROM direct_messages WHERE id = :id")
INSERT_WITH_STATUS = text(
    "INSERT INTO direct_messages"
    " (id, conversation_id, sender_id, text, sent_at, client_message_id,"
    " moderation_status)"
    " VALUES (:id, :conversation, :sender, 'Hola', :sent_at, gen_random_uuid(),"
    " :status)"
)
EXPLICIT = (ModerationStatus.APPROVED, ModerationStatus.IN_REVIEW)
QUEUED_FOR = text(
    "SELECT content_type, content_id, version FROM moderation_queue"
    " WHERE content_id = :id ORDER BY id"
)
STORED_MESSAGES = text("SELECT count(*) FROM direct_messages WHERE id = :id")
QUEUE_VERSION_CHECK = "ck_moderation_queue_version"
OUTBOX_ROWS_OF = text(
    "SELECT count(*) FROM direct_message_outbox WHERE message_id = :id"
)


async def _queued(
    database: AsyncEngine, content_id: uuid.UUID
) -> list[tuple[str, uuid.UUID, int]]:
    async with database.connect() as connection:
        rows = await connection.execute(QUEUED_FOR, {"id": content_id})
    return [(row[0], row[1], row[2]) for row in rows]


async def _outbox_rows(database: AsyncEngine, message_id: uuid.UUID) -> int:
    async with database.connect() as connection:
        return int(await connection.scalar(OUTBOX_ROWS_OF, {"id": message_id}) or 0)


async def _stored_messages(database: AsyncEngine, message_id: uuid.UUID) -> int:
    async with database.connect() as connection:
        return int(await connection.scalar(STORED_MESSAGES, {"id": message_id}) or 0)


def _invalid_enqueue(kind: ContentKind, content_id: uuid.UUID, version: int) -> Insert:
    # Version 0 breaks the CHECK of moderation_queue: a real failure of the queue
    # insert, inside the transaction of the message and its outbox row.
    return enqueue_statement(kind, content_id, 0)


async def _stored_status(database: AsyncEngine, message_id: uuid.UUID) -> str | None:
    async with database.connect() as connection:
        value = await connection.scalar(STORED_STATUS, {"id": message_id})
    return None if value is None else str(value)


async def test_tg81_c6_new_direct_message_is_stored_pending_by_default(
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    message = _message(conversation, one.id, NOW)
    assert message.moderation_status is ModerationStatus.PENDING

    saved = await messages.add(message)

    assert saved.moderation_status is ModerationStatus.PENDING
    assert await _stored_status(engine, message.id) == "pending"
    page = await messages.page(conversation.id, None, 50, one.id)
    assert [m.moderation_status for m in page.messages] == [ModerationStatus.PENDING]


@pytest.mark.parametrize("status", EXPLICIT)
async def test_tg81_c8_direct_message_with_explicit_status_is_stored_with_it(
    status: ModerationStatus,
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    message = _message(conversation, one.id, NOW).model_copy(
        update={"moderation_status": status}
    )

    saved = await messages.add(message)

    assert await _stored_status(engine, message.id) == status.value
    assert saved.moderation_status is status


@pytest.mark.parametrize("status", EXPLICIT)
async def test_tg81_c8_direct_message_status_round_trips_by_page_and_client_id(
    status: ModerationStatus,
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    message = _message(conversation, one.id, NOW).model_copy(
        update={"moderation_status": status}
    )
    await messages.add(message)

    page = await messages.page(conversation.id, None, 50, one.id)
    found = await messages.find_by_client_id(one.id, message.client_message_id)

    assert [m.moderation_status for m in page.messages] == [status]
    assert found is not None
    assert found.moderation_status is status


@pytest.mark.parametrize("status", ModerationStatus)
async def test_tg81_c8_direct_page_reads_the_status_stored_in_the_row(
    status: ModerationStatus,
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    message = _message(conversation, one.id, NOW)
    async with engine.begin() as connection:
        await connection.execute(
            INSERT_WITH_STATUS,
            {
                "id": message.id,
                "conversation": conversation.id,
                "sender": one.id,
                "sent_at": NOW,
                "status": status.value,
            },
        )

    page = await messages.page(conversation.id, None, 50, one.id)

    assert [m.moderation_status for m in page.messages] == [status]


async def test_tg81_t3_a_new_direct_message_is_queued_with_its_outbox_row(
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    # TG-81 (#709): missatge, outbox i cua de moderacio, en la mateixa transaccio
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    message = _message(conversation, one.id, NOW)

    await messages.add(message, origin="o1")

    assert await _queued(engine, message.id) == [("direct_message", message.id, 1)]
    assert await _outbox_rows(engine, message.id) == 1


async def test_tg81_t3_an_idempotent_retry_does_not_queue_the_direct_message_again(
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    first = _message(conversation, one.id, NOW)
    await messages.add(first)
    # Same sender and key, new id: the insert hits ON CONFLICT and stores nothing.
    retry = _message(
        conversation, one.id, NOW, client_message_id=first.client_message_id
    )

    stored = await messages.add(retry)

    assert stored.id == first.id
    assert await _queued(engine, first.id) == [("direct_message", first.id, 1)]
    assert await _queued(engine, retry.id) == []
    assert await _outbox_rows(engine, first.id) == 1


async def test_tg81_t3_a_message_to_a_blocked_conversation_queues_nothing(
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    blocks: UserBlockRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
) -> None:
    # Guard: the block is checked under the pair lock before the insert; the queue
    # row goes in the same transaction, so a refused message leaves no orphan.
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    await blocks.block(UserBlock.create(other.id, one.id))
    message = _message(conversation, one.id, NOW)

    with pytest.raises(ForbiddenError) as exc_info:
        await messages.add(message)

    assert exc_info.value.code == USER_BLOCKED
    assert await _queued(engine, message.id) == []
    assert await _outbox_rows(engine, message.id) == 0


async def test_tg81_t3_a_failed_queue_insert_rolls_back_the_message_and_its_outbox(
    conversations: DirectConversationRepository,  # noqa: F811
    messages: DirectMessageRepository,  # noqa: F811
    sessions: async_sessionmaker[AsyncSession],  # noqa: F811
    engine: AsyncEngine,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Guard: message, outbox row and queue row share one transaction, so if the
    # queue insert fails nothing is stored nor delivered.
    one, other = await _pair(sessions)
    conversation, _ = await conversations.get_or_create(one.id, other.id)
    message = _message(conversation, one.id, NOW)
    monkeypatch.setattr(direct_repository, "enqueue_statement", _invalid_enqueue)

    with pytest.raises(IntegrityError) as exc_info:
        await messages.add(message, origin="o1")

    assert QUEUE_VERSION_CHECK in str(exc_info.value.orig)
    assert await _stored_messages(engine, message.id) == 0
    assert await _outbox_rows(engine, message.id) == 0
    assert await _queued(engine, message.id) == []
