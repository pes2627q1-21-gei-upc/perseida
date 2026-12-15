"""TG-949: a direct message with a photo (ADR-0053)."""

import uuid

import pytest

from app.application.direct_chat.direct_chat_service import DirectChatService
from app.domain.shared.errors import ConflictError, ValidationError
from tests.fakes.direct_chat import DirectChatHarness

ALICE = uuid.uuid7()
BOB = uuid.uuid7()
IMAGE = f"chat/{uuid.uuid7()}.jpg"
OTHER_IMAGE = f"chat/{uuid.uuid7()}.png"


@pytest.fixture
def env() -> DirectChatHarness:
    harness = DirectChatHarness()
    harness.users.existing.update({ALICE, BOB})
    return harness


@pytest.fixture
def service(env: DirectChatHarness) -> DirectChatService:
    return DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
    )


async def _send(service, env, text, image_path, key):  # type: ignore[no-untyped-def]
    conversation, _ = await env.conversations.get_or_create(ALICE, BOB)
    return await service.send_message(
        ALICE,
        conversation.id,
        text,
        client_message_id=key,
        image_path=image_path,
    )


async def test_a_photo_without_text_is_stored(service, env) -> None:  # type: ignore[no-untyped-def]
    message = await _send(service, env, "", IMAGE, uuid.uuid4())

    assert message.image_path == IMAGE
    assert env.messages.messages == [message]


async def test_a_retry_returns_the_stored_message(service, env) -> None:  # type: ignore[no-untyped-def]
    key = uuid.uuid4()
    first = await _send(service, env, "hola", IMAGE, key)

    assert await _send(service, env, "hola", IMAGE, key) == first
    assert len(env.messages.messages) == 1


async def test_the_same_key_with_another_photo_is_a_conflict(service, env) -> None:  # type: ignore[no-untyped-def]
    key = uuid.uuid4()
    await _send(service, env, "hola", IMAGE, key)

    with pytest.raises(ConflictError):
        await _send(service, env, "hola", OTHER_IMAGE, key)


async def test_an_empty_message_without_photo_is_refused(service, env) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(ValidationError):
        await _send(service, env, "", None, uuid.uuid4())


async def test_the_overview_previews_a_photo_without_text(service, env) -> None:  # type: ignore[no-untyped-def]
    await _send(service, env, "", IMAGE, uuid.uuid4())

    [overview] = await service.list_conversations(ALICE)

    assert overview.last_message_preview == ""
    assert overview.last_message_has_image is True
