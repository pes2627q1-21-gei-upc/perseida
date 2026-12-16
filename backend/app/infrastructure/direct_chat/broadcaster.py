"""Fan out a durable DM to the participants' internal channels."""

import asyncio
import json
import uuid
from typing import Protocol

from app.application.shared.error_codes import PUBSUB_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.direct_chat.models import DirectMessage, DirectMessageKind
from app.domain.realtime.models import Frame, FrameType, direct_user_channel
from app.domain.shared.images import media_url


class CountedPublisher(Protocol):
    async def publish_counted(self, channel: str, message: str) -> int:
        """Publish and report subscribers at that instant."""
        ...


class DirectMessagePubSubBroadcaster:
    def __init__(self, pubsub: CountedPublisher, *, timeout_seconds: float) -> None:
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self._pubsub = pubsub
        self._timeout_seconds = timeout_seconds

    async def deliver(
        self, message: DirectMessage, *, recipient_id: uuid.UUID, origin: str | None
    ) -> int:
        # A live message is never hidden (TG-740): the frame keeps its fields.
        data = message.model_dump(
            mode="json", exclude={"client_message_id", "hidden", "image_path"}
        )
        # Only a photo carries its address: a text message keeps its frame.
        if message.image_path is not None:
            data["image_url"] = media_url(message.image_path)
        # A text message keeps the frame it always had; only the minigame ones
        # (TG-97) carry their kind and challenge.
        if message.kind is DirectMessageKind.TEXT:
            del data["kind"], data["minigame_challenge_id"]
        # TG-81: only an approved message is delivered; the dump excludes the status
        data["moderation_status"] = message.moderation_status.value
        frame = Frame(type=FrameType.DM_MESSAGE, payload=data)
        envelope = json.dumps(
            {"from": origin, "frame": frame.model_dump(mode="json", exclude_none=True)}
        )
        try:
            async with asyncio.timeout(self._timeout_seconds):
                recipients = await self._pubsub.publish_counted(
                    direct_user_channel(recipient_id), envelope
                )
                await self._pubsub.publish_counted(
                    direct_user_channel(message.sender_id), envelope
                )
        except TimeoutError as exc:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE) from exc
        return recipients
