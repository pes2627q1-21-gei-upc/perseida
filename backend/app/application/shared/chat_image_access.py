"""The photo of a chat message must be one its sender uploaded (TG-949, ADR-0053)."""

import uuid

from app.domain.shared.errors import ValidationError
from app.domain.shared.images import CHAT_IMAGE_NOT_UPLOADED
from app.domain.shared.ports import ChatImageUploads


async def require_uploaded_by(
    uploads: ChatImageUploads | None, user_id: uuid.UUID, image_path: str
) -> None:
    """Refuse a photo that ``user_id`` did not upload (or whose claim expired).

    Without a registry no photo is accepted: it fails closed.

    Raises:
        ValidationError: CHAT_IMAGE_NOT_UPLOADED.
        ExternalServiceError: if the registry is unavailable.
    """
    if uploads is None or await uploads.uploaded_by(image_path) != user_id:
        raise ValidationError(
            CHAT_IMAGE_NOT_UPLOADED, "The photo was not uploaded by the sender."
        )
