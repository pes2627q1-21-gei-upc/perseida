"""The frame of a delivered direct message (TG-65), with the minigame ones (TG-97)."""

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from app.domain.direct_chat.models import DirectMessage, DirectMessageKind
from app.infrastructure.direct_chat.broadcaster import DirectMessagePubSubBroadcaster

SENDER = uuid.uuid7()
RECIPIENT = uuid.uuid7()


class RecordingPublisher:
    def __init__(self) -> None:
        self.published: list[tuple[str, dict[str, Any]]] = []

    async def publish_counted(self, channel: str, message: str) -> int:
        self.published.append((channel, json.loads(message)))
        return 1


def _message(**changes: Any) -> DirectMessage:
    values: dict[str, Any] = {
        "id": uuid.uuid7(),
        "conversation_id": uuid.uuid7(),
        "sender_id": SENDER,
        "text": "Hola",
        "sent_at": datetime(2026, 12, 7, 12, 0, tzinfo=UTC),
        "client_message_id": uuid.uuid7(),
    }
    return DirectMessage(**(values | changes))


async def _payload(message: DirectMessage) -> dict[str, Any]:
    publisher = RecordingPublisher()
    await DirectMessagePubSubBroadcaster(publisher, timeout_seconds=1).deliver(
        message, recipient_id=RECIPIENT, origin=None
    )
    payload: dict[str, Any] = publisher.published[0][1]["frame"]["payload"]
    return payload


async def test_a_text_message_keeps_the_frame_it_always_had() -> None:
    payload = await _payload(_message())

    # Without the minigame fields (TG-97); with the moderation status (TG-81).
    assert set(payload) == {
        "id",
        "conversation_id",
        "sender_id",
        "text",
        "sent_at",
        "moderation_status",
    }


async def test_tg97_a_minigame_message_carries_its_kind_and_challenge() -> None:
    challenge_id = uuid.uuid7()

    payload = await _payload(
        _message(
            kind=DirectMessageKind.MINIGAME_RESULT, minigame_challenge_id=challenge_id
        )
    )

    assert payload["kind"] == "minigame_result"
    assert payload["minigame_challenge_id"] == str(challenge_id)
