"""The minigame messages in the direct chat (TG-97).

The challenge and the result are posted as messages of the conversation of the
two players, written in the language of the one who receives them, so that the
push notification reads well. The app draws them as cards from their kind.
"""

import uuid
from typing import Protocol

from app.application.direct_chat.direct_chat_service import DirectChatService
from app.domain.direct_chat.models import DirectMessageKind
from app.domain.minigame.models import Challenge
from app.domain.shared.language import Language
from app.domain.users.models import User
from app.infrastructure.persistence.errors import database_errors

CHALLENGE_TEXT = {
    Language.CA: "T'he reptat al minijoc d'astronomia!",
    Language.ES: "¡Te he retado al minijuego de astronomía!",
    Language.EN: "I've challenged you to the astronomy minigame!",
}
RESULT_TEXT = {
    Language.CA: "Repte acabat: jo {sender}, tu {recipient}.",
    Language.ES: "Reto terminado: yo {sender}, tú {recipient}.",
    Language.EN: "Challenge over: me {sender}, you {recipient}.",
}
# Who played without the time limit (WCAG 2.2.1), so the other one knows.
UNTIMED_TEXT = {
    "sender": {
        Language.CA: " He jugat sense límit de temps.",
        Language.ES: " He jugado sin límite de tiempo.",
        Language.EN: " I played without the time limit.",
    },
    "recipient": {
        Language.CA: " Has jugat sense límit de temps.",
        Language.ES: " Has jugado sin límite de tiempo.",
        Language.EN: " You played without the time limit.",
    },
    "both": {
        Language.CA: " Tots dos hem jugat sense límit de temps.",
        Language.ES: " Los dos hemos jugado sin límite de tiempo.",
        Language.EN: " We both played without the time limit.",
    },
}


class UserReader(Protocol):
    """Where the language of each player is read (the users repository)."""

    async def get_by_id(self, user_id: uuid.UUID) -> User | None: ...


class DirectChatChallengeAnnouncer:
    """``ChallengeAnnouncer`` that posts in the direct chat."""

    def __init__(self, chat: DirectChatService, users: UserReader) -> None:
        self._chat = chat
        self._users = users

    async def challenge_sent(self, challenge: Challenge) -> None:
        language = await self._language(challenge.opponent_id)
        await self._chat.post_minigame_message(
            challenge.challenger_id,
            challenge.opponent_id,
            kind=DirectMessageKind.MINIGAME_CHALLENGE,
            challenge_id=challenge.id,
            text=CHALLENGE_TEXT[language],
        )

    async def result_ready(self, challenge: Challenge, sender_id: uuid.UUID) -> None:
        result = challenge.result()
        if result is None:
            return
        recipient_id = (
            challenge.opponent_id
            if sender_id == challenge.challenger_id
            else challenge.challenger_id
        )
        language = await self._language(recipient_id)
        text = RESULT_TEXT[language].format(
            sender=result.scores[sender_id], recipient=result.scores[recipient_id]
        )
        untimed = {play.user_id for play in challenge.plays if play.untimed}
        if untimed == {sender_id, recipient_id}:
            text += UNTIMED_TEXT["both"][language]
        elif sender_id in untimed:
            text += UNTIMED_TEXT["sender"][language]
        elif recipient_id in untimed:
            text += UNTIMED_TEXT["recipient"][language]
        await self._chat.post_minigame_message(
            sender_id,
            recipient_id,
            kind=DirectMessageKind.MINIGAME_RESULT,
            challenge_id=challenge.id,
            text=text,
        )

    async def _language(self, user_id: uuid.UUID) -> Language:
        # The service lets only ExternalServiceError pass once the challenge is
        # stored, so the driver errors of the users repository are mapped here
        # (review of PR #279, ADR-0018).
        with database_errors():
            user = await self._users.get_by_id(user_id)
        return user.preferred_language if user is not None else Language.CA
