"""The content of a chat frame (TG-949): shared by the room and the direct chat."""

from typing import Any

from app.application.realtime.errors import VALIDATION_ERROR
from app.domain.shared.errors import ValidationError
from app.domain.shared.images import INVALID_IMAGE


def message_content_of(payload: dict[str, Any]) -> tuple[str, str | None]:
    """The text and the photo path of a message frame: at least one of them.

    Raises:
        ValidationError: VALIDATION_ERROR if the text is not a string or the frame has
            neither text nor photo; INVALID_IMAGE if the photo is not a string.
    """
    image = payload.get("image")
    if image is not None and not isinstance(image, str):
        raise ValidationError(INVALID_IMAGE, "The photo must be an uploaded one.")
    text = payload.get("text", "" if image is not None else None)
    if not isinstance(text, str):
        raise ValidationError(VALIDATION_ERROR, "The message needs a text.")
    return text, image
