"""DirectMessageResponse of the history (TG-65), with the minigame messages (TG-97)."""

import uuid
from datetime import UTC, datetime
from typing import Any

from app.domain.direct_chat.models import DirectMessage, DirectMessageKind
from app.infrastructure.direct_chat.schemas import DirectMessageResponse


def _message(**changes: Any) -> DirectMessage:
    values: dict[str, Any] = {
        "id": uuid.uuid7(),
        "conversation_id": uuid.uuid7(),
        "sender_id": uuid.uuid7(),
        "text": "Hola",
        "sent_at": datetime(2026, 12, 7, 12, 0, tzinfo=UTC),
        "client_message_id": uuid.uuid7(),
    }
    return DirectMessage(**(values | changes))


def test_a_text_message_has_kind_text_and_no_challenge() -> None:
    response = DirectMessageResponse.model_validate(_message(), from_attributes=True)

    assert response.kind is DirectMessageKind.TEXT
    assert response.minigame_challenge_id is None


def test_tg97_a_minigame_message_says_its_kind_and_challenge() -> None:
    challenge_id = uuid.uuid7()

    response = DirectMessageResponse.model_validate(
        _message(
            kind=DirectMessageKind.MINIGAME_CHALLENGE,
            minigame_challenge_id=challenge_id,
        ),
        from_attributes=True,
    )

    body = response.model_dump(mode="json")
    assert body["kind"] == "minigame_challenge"
    assert body["minigame_challenge_id"] == str(challenge_id)
