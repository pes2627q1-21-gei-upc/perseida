"""TG-949: the WebSocket handlers accept a photo reference (ADR-0053)."""

import uuid
from typing import Any

import pytest

from app.application.chat.chat_service import ChatService
from app.application.direct_chat.direct_chat_service import DirectChatService
from app.application.realtime.room_handler import RoomRequest
from app.application.users.user_service import UserService
from app.domain.shared.errors import ValidationError
from app.domain.shared.images import INVALID_IMAGE
from app.infrastructure.chat.ws_handler import CHAT_ROOM_PREFIX, ChatWsHandler
from app.infrastructure.direct_chat.ws_handler import DirectWsHandler
from tests.fakes.chat import ChatFakes
from tests.fakes.chat_image_uploads import FakeChatImageUploads
from tests.fakes.direct_chat import DirectChatHarness
from tests.fakes.pubsub import FakePubSub
from tests.fakes.users import InMemoryUserRepository
from tests.unit.infrastructure.chat.test_chat_ws_handler import SUB, account

IMAGE = "chat/0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0e.jpg"


@pytest.fixture
def env() -> ChatFakes:
    return ChatFakes()


@pytest.fixture
def handler(env: ChatFakes) -> ChatWsHandler:
    service = ChatService(
        env,
        env,
        env,
        env,
        env,
        outing_participants=env,
        image_uploads=FakeChatImageUploads({IMAGE: env.user}),
    )
    users = UserService(InMemoryUserRepository(account(env.user, SUB)))
    return ChatWsHandler(lambda: service, lambda: users)


def _request(env: ChatFakes) -> RoomRequest:
    return RoomRequest(sub=SUB, conn_id="c-1", room=f"{CHAT_ROOM_PREFIX}{env.event}")


def _payload(**extra: Any) -> dict[str, Any]:
    return {"client_message_id": str(uuid.uuid4()), **extra}


async def test_a_room_message_with_a_photo_and_no_text(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    await handler.message(_request(env), _payload(image=IMAGE))

    [stored] = env.messages
    assert stored.text == ""
    assert stored.image_path == IMAGE


async def test_a_room_message_with_text_and_photo(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    await handler.message(_request(env), _payload(text="mira", image=IMAGE))

    assert env.messages[0].text == "mira"
    assert env.messages[0].image_path == IMAGE


@pytest.mark.parametrize("image", [5, "posts/x.jpg", "chat/../x.jpg", ""])
async def test_a_room_message_with_a_bad_photo_reference(
    handler: ChatWsHandler, env: ChatFakes, image: Any
) -> None:
    with pytest.raises(ValidationError):
        await handler.message(_request(env), _payload(text="x", image=image))

    assert env.messages == []


async def test_a_bad_reference_has_the_invalid_image_code(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    with pytest.raises(ValidationError) as exc:
        await handler.message(_request(env), _payload(text="x", image="posts/x.jpg"))

    assert exc.value.code == INVALID_IMAGE


async def test_a_room_message_with_neither_text_nor_photo_is_refused(
    handler: ChatWsHandler, env: ChatFakes
) -> None:
    with pytest.raises(ValidationError):
        await handler.message(_request(env), _payload())


# --- direct chat ---------------------------------------------------------------


async def test_a_direct_message_with_a_photo_and_no_text() -> None:
    alice, bob = uuid.uuid7(), uuid.uuid7()
    env = DirectChatHarness()
    env.users.existing.update({alice, bob})
    service = DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
        image_uploads=FakeChatImageUploads({IMAGE: alice}),
    )
    users = UserService(InMemoryUserRepository(account(alice, SUB)))
    handler = DirectWsHandler(lambda: service, lambda: users, FakePubSub(), env.chat)
    conversation, _ = await env.conversations.get_or_create(alice, bob)

    await handler.send(
        SUB,
        "conn-1",
        {
            "conversation_id": str(conversation.id),
            "client_message_id": str(uuid.uuid4()),
            "image": IMAGE,
        },
    )

    [stored] = env.messages.messages
    assert stored.text == ""
    assert stored.image_path == IMAGE
