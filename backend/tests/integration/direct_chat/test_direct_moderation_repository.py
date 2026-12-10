"""SqlDirectMessageRepository saves and reads the moderation status (TG-81, task 2/8).

Criteria 6 and 8 of the US: a new message is stored ``pending`` unless the domain says
otherwise, and the status written is the one read back (by add, by client id and by
page). Same fixtures as ``test_direct_chat_repository`` (real PostgreSQL, own rows).
"""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.domain.direct_chat.ports import (
    DirectConversationRepository,
    DirectMessageRepository,
)
from app.domain.shared.moderation import ModerationStatus
from tests.integration.direct_chat.test_direct_chat_repository import (  # noqa: F401
    NOW,
    _message,
    _pair,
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
    page = await messages.page(conversation.id, None, 50)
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

    page = await messages.page(conversation.id, None, 50)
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

    page = await messages.page(conversation.id, None, 50)

    assert [m.moderation_status for m in page.messages] == [status]
