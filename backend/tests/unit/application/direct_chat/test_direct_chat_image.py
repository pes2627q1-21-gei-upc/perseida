"""TG-949: a direct message with a photo (ADR-0053)."""

import uuid

import pytest

from app.application.direct_chat.direct_chat_service import DirectChatService
from app.domain.direct_chat.models import DirectMessage
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.errors import ConflictError, ValidationError
from app.domain.shared.images import CHAT_IMAGE_NOT_UPLOADED
from tests.fakes.chat_image_uploads import FakeChatImageUploads
from tests.fakes.direct_chat import DirectChatHarness

ALICE = uuid.uuid7()
BOB = uuid.uuid7()
IMAGE = "chat/0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0e.jpg"
OTHER_IMAGE = "chat/0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0f.png"


@pytest.fixture
def env() -> DirectChatHarness:
    harness = DirectChatHarness()
    harness.users.existing.update({ALICE, BOB})
    return harness


@pytest.fixture
def uploads() -> FakeChatImageUploads:
    return FakeChatImageUploads({IMAGE: ALICE, OTHER_IMAGE: ALICE})


@pytest.fixture
def service(
    env: DirectChatHarness, uploads: FakeChatImageUploads
) -> DirectChatService:
    return DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
        image_uploads=uploads,
    )


async def _send(
    service: DirectChatService,
    env: DirectChatHarness,
    text: str,
    image_path: str | None,
    key: uuid.UUID,
) -> DirectMessage:
    conversation, _ = await env.conversations.get_or_create(ALICE, BOB)
    return await service.send_message(
        ALICE,
        conversation.id,
        text,
        client_message_id=key,
        image_path=image_path,
    )


async def test_a_photo_without_text_is_stored(
    service: DirectChatService, env: DirectChatHarness
) -> None:
    message = await _send(service, env, "", IMAGE, uuid.uuid4())

    assert message.image_path == IMAGE
    assert env.messages.messages == [message]


async def test_a_retry_returns_the_stored_message(
    service: DirectChatService, env: DirectChatHarness
) -> None:
    key = uuid.uuid4()
    first = await _send(service, env, "hola", IMAGE, key)

    assert await _send(service, env, "hola", IMAGE, key) == first
    assert len(env.messages.messages) == 1


async def test_the_same_key_with_another_photo_is_a_conflict(
    service: DirectChatService, env: DirectChatHarness
) -> None:
    key = uuid.uuid4()
    await _send(service, env, "hola", IMAGE, key)

    with pytest.raises(ConflictError):
        await _send(service, env, "hola", OTHER_IMAGE, key)


async def test_an_empty_message_without_photo_is_refused(
    service: DirectChatService, env: DirectChatHarness
) -> None:
    with pytest.raises(ValidationError):
        await _send(service, env, "", None, uuid.uuid4())


async def test_the_overview_previews_a_photo_without_text(
    service: DirectChatService, env: DirectChatHarness
) -> None:
    await _send(service, env, "", IMAGE, uuid.uuid4())

    [overview] = await service.list_conversations(ALICE)

    assert overview.last_message_preview == ""
    assert overview.last_message_has_image is True


# --- who uploaded the photo (ADR-0053) -------------------------------------------


async def test_a_photo_uploaded_by_someone_else_is_refused(
    service: DirectChatService, env: DirectChatHarness, uploads: FakeChatImageUploads
) -> None:
    uploads.owners[IMAGE] = BOB

    with pytest.raises(ValidationError) as exc:
        await _send(service, env, "", IMAGE, uuid.uuid4())

    assert exc.value.code == CHAT_IMAGE_NOT_UPLOADED
    assert env.messages.messages == []


async def test_a_photo_nobody_uploaded_is_refused(
    service: DirectChatService, env: DirectChatHarness, uploads: FakeChatImageUploads
) -> None:
    uploads.owners.clear()

    with pytest.raises(ValidationError) as exc:
        await _send(service, env, "hola", IMAGE, uuid.uuid4())

    assert exc.value.code == CHAT_IMAGE_NOT_UPLOADED
    assert env.messages.messages == []


async def test_without_a_registry_no_photo_is_accepted(
    env: DirectChatHarness,
) -> None:
    service = DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
    )

    with pytest.raises(ValidationError) as exc:
        await _send(service, env, "", IMAGE, uuid.uuid4())

    assert exc.value.code == CHAT_IMAGE_NOT_UPLOADED


async def test_the_registry_being_down_is_a_service_error_and_stores_nothing(
    service: DirectChatService, env: DirectChatHarness, uploads: FakeChatImageUploads
) -> None:
    uploads.down = True

    with pytest.raises(ExternalServiceError):
        await _send(service, env, "", IMAGE, uuid.uuid4())

    assert env.messages.messages == []


async def test_a_retry_of_a_stored_message_does_not_ask_again(
    service: DirectChatService, env: DirectChatHarness, uploads: FakeChatImageUploads
) -> None:
    key = uuid.uuid4()
    first = await _send(service, env, "", IMAGE, key)
    uploads.owners.clear()

    assert await _send(service, env, "", IMAGE, key) == first


async def test_a_text_message_never_asks_the_registry(
    service: DirectChatService, env: DirectChatHarness, uploads: FakeChatImageUploads
) -> None:
    await _send(service, env, "hola", None, uuid.uuid4())

    assert uploads.lookups == []
