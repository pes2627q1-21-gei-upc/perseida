"""TG-81 (#712): the frame ``dm.message`` carries the moderation status."""

import json
import uuid

from app.domain.direct_chat.models import DirectMessage
from app.domain.realtime.models import direct_user_channel
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.direct_chat.broadcaster import DirectMessagePubSubBroadcaster

SENDER = uuid.uuid7()
RECIPIENT = uuid.uuid7()


class RecordingPublisher:
    """Counted publisher that records what it is given; one subscriber each."""

    def __init__(self) -> None:
        self.published: list[tuple[str, str]] = []

    async def publish_counted(self, channel: str, message: str) -> int:
        self.published.append((channel, message))
        return 1


def _approved() -> DirectMessage:
    message = DirectMessage.create(
        conversation_id=uuid.uuid7(),
        sender_id=SENDER,
        text="hola",
        client_message_id=uuid.uuid4(),
    )
    return message.model_copy(update={"moderation_status": ModerationStatus.APPROVED})


async def test_tg81_ws_the_dm_message_frame_carries_the_approved_status() -> None:
    publisher = RecordingPublisher()
    broadcaster = DirectMessagePubSubBroadcaster(publisher, timeout_seconds=1.0)
    message = _approved()

    await broadcaster.deliver(message, recipient_id=RECIPIENT, origin="conn-1")

    assert [channel for channel, _ in publisher.published] == [
        direct_user_channel(RECIPIENT),
        direct_user_channel(SENDER),
    ]
    for _, envelope in publisher.published:
        frame = json.loads(envelope)["frame"]
        assert frame["type"] == "dm.message"
        assert frame["payload"]["moderation_status"] == "approved"
        # the explicit status does not bring back the excluded fields
        assert frame["payload"] == {
            # A text message carries no minigame fields (TG-97).
            **message.model_dump(
                mode="json",
                exclude={
                    "client_message_id",
                    "hidden",
                    "image_path",
                    "kind",
                    "minigame_challenge_id",
                },
            ),
            "moderation_status": "approved",
        }
