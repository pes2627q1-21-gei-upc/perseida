"""TG-949: a chat message can carry a photo (ADR-0053), alone or with a text."""

import uuid

import pytest

from app.domain.chat.models import ChatAuthor, ChatMessage
from app.domain.direct_chat.models import DirectMessage
from app.domain.shared.errors import ValidationError
from app.domain.shared.images import INVALID_IMAGE, is_chat_image_path, media_url

UUID = "0193c1a0-7b2e-7c3a-9d4e-5f6a7b8c9d0e"
IMAGE = f"chat/{UUID}.jpg"
AUTHOR = ChatAuthor(id=uuid.uuid7(), name="Ada")


def _chat(text: str, image_path: str | None = None) -> ChatMessage:
    return ChatMessage.create(
        room_id=uuid.uuid7(),
        author=AUTHOR,
        text=text,
        client_message_id=uuid.uuid4(),
        image_path=image_path,
    )


def _direct(text: str, image_path: str | None = None) -> DirectMessage:
    return DirectMessage.create(
        conversation_id=uuid.uuid7(),
        sender_id=uuid.uuid7(),
        text=text,
        client_message_id=uuid.uuid4(),
        image_path=image_path,
    )


@pytest.mark.parametrize("build", [_chat, _direct])
def test_a_photo_without_text_is_a_message(build) -> None:  # type: ignore[no-untyped-def]
    message = build("", IMAGE)

    assert message.text == ""
    assert message.image_path == IMAGE


@pytest.mark.parametrize("build", [_chat, _direct])
def test_a_photo_keeps_its_cleaned_caption(build) -> None:  # type: ignore[no-untyped-def]
    assert build("  Mira la Lluna ", IMAGE).text == "Mira la Lluna"


@pytest.mark.parametrize("build", [_chat, _direct])
@pytest.mark.parametrize("text", ["", "   ", "​"])
def test_no_text_and_no_photo_is_still_empty(build, text: str) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(ValidationError):
        build(text)


@pytest.mark.parametrize("build", [_chat, _direct])
def test_a_text_message_has_no_photo(build) -> None:  # type: ignore[no-untyped-def]
    assert build("hola").image_path is None


@pytest.mark.parametrize("build", [_chat, _direct])
@pytest.mark.parametrize(
    "path",
    [
        "posts/0193.jpg",
        "../chat/x.jpg",
        "chat/../posts/x.jpg",
        "chat/not-a-uuid.jpg",
        f"chat/{UUID}.gif",
        f"/media/chat/{UUID}.jpg",
        f"https://evil.example/chat/{UUID}.jpg",
    ],
)
def test_only_a_stored_chat_photo_can_be_attached(build, path: str) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(ValidationError) as exc:
        build("hola", path)

    assert exc.value.code == INVALID_IMAGE


def test_is_chat_image_path_accepts_jpg_and_png() -> None:
    assert is_chat_image_path(f"chat/{UUID}.png")
    assert is_chat_image_path(IMAGE)
    assert not is_chat_image_path("chat/x.jpg")


def test_media_url() -> None:
    assert media_url(IMAGE) == f"/media/{IMAGE}"
    assert media_url(None) is None
