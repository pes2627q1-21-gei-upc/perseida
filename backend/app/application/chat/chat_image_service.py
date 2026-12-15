"""Upload of the photos of the chats (TG-949, ADR-0053).

The photo is stored first; the message that carries it is sent afterwards, by the
WebSocket, with the returned path and the usual ``client_message_id``.
"""

import logging
import uuid

from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import (
    ExternalServiceError,
    PayloadTooLargeError,
    RateLimitedError,
)
from app.domain.chat.ports import ChatImageStore
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE
from app.domain.shared.ports import ChatImageUploads, SendRateLimiter

logger = logging.getLogger(__name__)


class ChatImageService:
    def __init__(
        self,
        images: ChatImageStore,
        limiter: SendRateLimiter,
        uploads: ChatImageUploads,
    ) -> None:
        self._images = images
        self._limiter = limiter
        self._uploads = uploads

    async def upload(self, user_id: uuid.UUID, data: bytes) -> str:
        """Store a photo for a chat message and return its path.

        The size is checked first, then the rate limit, and only then is the photo
        decoded and stored (re-encoded, with no metadata). The path is registered to
        the author, who is the only one that can send it (ADR-0053).

        Raises:
            PayloadTooLargeError: ``IMAGE_TOO_LARGE`` over 5 MB.
            RateLimitedError: ``RATE_LIMITED`` if the author uploads too often.
            ValidationError: ``INVALID_IMAGE`` if it is not a JPEG, PNG or WebP.
            ExternalServiceError: ``MEDIA_UNAVAILABLE`` if it cannot be written, or
                the registry of uploads is unavailable.
        """
        if len(data) > IMAGE_MAX_BYTES:
            raise PayloadTooLargeError(
                IMAGE_TOO_LARGE, f"The image must be at most {IMAGE_MAX_BYTES} bytes"
            )
        await self._check_rate(user_id)
        path = await self._images.save(data)
        await self._uploads.register(user_id, path)
        return path

    async def _check_rate(self, user_id: uuid.UUID) -> None:
        # Fail open: Redis is only a cache (ADR-0005), so a down counter must not
        # block the chat.
        try:
            allowed = await self._limiter.hit(user_id)
        except ExternalServiceError:
            logger.warning("Chat upload rate limiter unavailable", exc_info=True)
            return
        if not allowed:
            raise RateLimitedError(RATE_LIMITED)
