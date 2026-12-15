"""TG-949: a room message with a photo (ADR-0053)."""

import uuid

import pytest

from app.application.chat.chat_service import ChatService
from app.domain.chat.models import ChatMessage, RoomTarget
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.errors import ConflictError, ValidationError
from app.domain.shared.images import CHAT_IMAGE_NOT_UPLOADED
from tests.fakes.chat import ChatFakes
from tests.fakes.chat_image_uploads import FakeChatImageUploads

IMAGE = "chat/0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0e.jpg"
OTHER_IMAGE = "chat/0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0f.png"


@pytest.fixture
def env() -> ChatFakes:
    return ChatFakes()


@pytest.fixture
def uploads(env: ChatFakes) -> FakeChatImageUploads:
    return FakeChatImageUploads({IMAGE: env.user, OTHER_IMAGE: env.user})


@pytest.fixture
def service(env: ChatFakes, uploads: FakeChatImageUploads) -> ChatService:
    return ChatService(
        env, env, env, env, env, outing_participants=env, image_uploads=uploads
    )


async def _send(
    service: ChatService,
    env: ChatFakes,
    text: str,
    image_path: str | None,
    key: uuid.UUID,
) -> ChatMessage:
    return await service.send_message(
        env.user,
        RoomTarget.event(env.event),
        text,
        client_message_id=key,
        author_name=None,
        image_path=image_path,
    )


async def test_a_photo_without_text_is_stored_pending(
    service: ChatService, env: ChatFakes
) -> None:
    message = await _send(service, env, "", IMAGE, uuid.uuid4())

    assert message.text == ""
    assert message.image_path == IMAGE
    assert env.messages == [message]


async def test_a_retry_with_the_same_photo_returns_the_stored_message(
    service: ChatService, env: ChatFakes
) -> None:
    key = uuid.uuid4()
    first = await _send(service, env, "hola", IMAGE, key)

    again = await _send(service, env, "hola", IMAGE, key)

    assert again == first
    assert len(env.messages) == 1


async def test_the_same_key_with_another_photo_is_a_conflict(
    service: ChatService, env: ChatFakes
) -> None:
    key = uuid.uuid4()
    await _send(service, env, "hola", IMAGE, key)

    with pytest.raises(ConflictError):
        await _send(service, env, "hola", OTHER_IMAGE, key)


async def test_the_same_key_with_no_photo_is_a_conflict(
    service: ChatService, env: ChatFakes
) -> None:
    key = uuid.uuid4()
    await _send(service, env, "hola", IMAGE, key)

    with pytest.raises(ConflictError):
        await _send(service, env, "hola", None, key)


async def test_an_empty_message_without_photo_is_still_refused(
    service: ChatService, env: ChatFakes
) -> None:
    with pytest.raises(ValidationError):
        await _send(service, env, "", None, uuid.uuid4())

    assert env.messages == []


# --- who uploaded the photo (ADR-0053) -------------------------------------------


async def test_a_photo_uploaded_by_someone_else_is_refused(
    service: ChatService, env: ChatFakes, uploads: FakeChatImageUploads
) -> None:
    uploads.owners[IMAGE] = uuid.uuid7()

    with pytest.raises(ValidationError) as exc:
        await _send(service, env, "", IMAGE, uuid.uuid4())

    assert exc.value.code == CHAT_IMAGE_NOT_UPLOADED
    assert env.messages == []


async def test_a_photo_nobody_uploaded_is_refused(
    service: ChatService, env: ChatFakes, uploads: FakeChatImageUploads
) -> None:
    uploads.owners.clear()

    with pytest.raises(ValidationError) as exc:
        await _send(service, env, "hola", IMAGE, uuid.uuid4())

    assert exc.value.code == CHAT_IMAGE_NOT_UPLOADED
    assert env.messages == []


async def test_without_a_registry_no_photo_is_accepted(env: ChatFakes) -> None:
    service = ChatService(env, env, env, env, env, outing_participants=env)

    with pytest.raises(ValidationError) as exc:
        await _send(service, env, "", IMAGE, uuid.uuid4())

    assert exc.value.code == CHAT_IMAGE_NOT_UPLOADED


async def test_the_registry_being_down_is_a_service_error_and_stores_nothing(
    service: ChatService, env: ChatFakes, uploads: FakeChatImageUploads
) -> None:
    uploads.down = True

    with pytest.raises(ExternalServiceError):
        await _send(service, env, "", IMAGE, uuid.uuid4())

    assert env.messages == []


async def test_a_retry_of_a_stored_message_does_not_ask_again(
    service: ChatService, env: ChatFakes, uploads: FakeChatImageUploads
) -> None:
    # The claim of the photo may have expired by the time the app retries.
    key = uuid.uuid4()
    first = await _send(service, env, "", IMAGE, key)
    uploads.owners.clear()

    assert await _send(service, env, "", IMAGE, key) == first


async def test_a_text_message_never_asks_the_registry(
    service: ChatService, env: ChatFakes, uploads: FakeChatImageUploads
) -> None:
    await _send(service, env, "hola", None, uuid.uuid4())

    assert uploads.lookups == []
