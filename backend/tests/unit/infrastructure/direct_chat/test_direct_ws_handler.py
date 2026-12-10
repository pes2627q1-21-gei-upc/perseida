"""TG-81 (#712): the ack of ``dm.send`` carries the moderation status."""

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest

from app.application.direct_chat.direct_chat_service import DirectChatService
from app.application.users.user_service import UserService
from app.domain.direct_chat.models import DirectConversation
from app.domain.shared.account import AccountStatus
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.direct_chat.ws_handler import DirectWsHandler
from tests.fakes.direct_chat import DirectChatHarness
from tests.fakes.pubsub import FakePubSub
from tests.fakes.users import InMemoryUserRepository

SUB = "google-sub-dm-1"
ALICE = uuid.uuid7()
BOB = uuid.uuid7()


def _account(user_id: uuid.UUID, sub: str) -> User:
    now = datetime.now(UTC)
    return User(
        id=user_id,
        google_sub=sub,
        email=f"{sub}@example.com",
        status=AccountStatus.ACTIVE,
        created_at=now,
        last_login_at=now,
    )


@pytest.fixture
def env() -> DirectChatHarness:
    harness = DirectChatHarness()
    harness.users.existing.update({ALICE, BOB})
    return harness


@pytest.fixture
def handler(env: DirectChatHarness) -> DirectWsHandler:
    service = DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
    )
    users = UserService(InMemoryUserRepository(_account(ALICE, SUB)))
    return DirectWsHandler(lambda: service, lambda: users, FakePubSub(), env.chat)


async def _conversation(env: DirectChatHarness) -> DirectConversation:
    conversation, _ = await env.conversations.get_or_create(ALICE, BOB)
    return conversation


def _payload(
    conversation: DirectConversation, key: uuid.UUID | None = None
) -> dict[str, Any]:
    return {
        "conversation_id": str(conversation.id),
        "text": "hola",
        "client_message_id": str(key or uuid.uuid4()),
    }


async def test_tg81_ws_the_ack_of_a_new_dm_is_pending(
    handler: DirectWsHandler, env: DirectChatHarness
) -> None:
    conversation = await _conversation(env)

    ack = await handler.send(SUB, "conn-1", _payload(conversation))

    [stored] = env.messages.messages
    assert ack["moderation_status"] == "pending"
    assert ack == {
        "id": str(stored.id),
        "sent_at": stored.model_dump(mode="json")["sent_at"],
        "moderation_status": "pending",
    }


@pytest.mark.parametrize(
    "status", [ModerationStatus.APPROVED, ModerationStatus.IN_REVIEW]
)
async def test_tg81_ws_the_ack_of_a_dm_retry_is_the_real_status_of_the_stored_one(
    handler: DirectWsHandler, env: DirectChatHarness, status: ModerationStatus
) -> None:
    conversation = await _conversation(env)
    key = uuid.uuid4()
    await handler.send(SUB, "conn-1", _payload(conversation, key))
    # the worker resolves it between the first send and the retry
    [stored] = env.messages.messages
    env.messages.messages[:] = [stored.model_copy(update={"moderation_status": status})]

    ack = await handler.send(SUB, "conn-2", _payload(conversation, key))

    assert ack["moderation_status"] == status.value
    assert ack["id"] == str(stored.id)
    assert len(env.messages.messages) == 1
