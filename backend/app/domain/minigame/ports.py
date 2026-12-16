import uuid
from collections.abc import Sequence
from typing import Protocol

from pydantic import BaseModel, ConfigDict

from app.domain.minigame.models import Challenge, MinigameQuestion, MinigameTopic, Play


class MinigameStats(BaseModel):
    """What a user has done in the minigame, for the achievements and the record."""

    model_config = ConfigDict(frozen=True)

    played: int = 0
    won: int = 0
    records_beaten: int = 0
    challenges_sent: int = 0
    best_score: int | None = None


class FinishedPlay(BaseModel):
    """What storing a play decided: the record it was compared with, and whether
    it beats it."""

    model_config = ConfigDict(frozen=True)

    previous_best: int | None
    record_beaten: bool


class MinigameQuestionBank(Protocol):
    """The bank of questions, versioned in the repository (read only)."""

    def topics(self) -> dict[uuid.UUID, MinigameTopic]:
        """Return the topic of every question of the bank."""
        ...

    def get_many(
        self, question_ids: Sequence[uuid.UUID]
    ) -> dict[uuid.UUID, MinigameQuestion]:
        """Return the questions with ``question_ids``.

        Raises:
            LookupError: if one of them is not in the bank.
        """
        ...


class ChallengeRepository(Protocol):
    """Durable storage of the challenges and their plays."""

    async def add(self, challenge: Challenge) -> None:
        """Store a new challenge (without plays)."""
        ...

    async def get(self, challenge_id: uuid.UUID) -> Challenge | None:
        """Return the challenge with its plays, or None."""
        ...

    async def start_play(self, challenge_id: uuid.UUID, play: Play) -> Play:
        """Store a started play unless the user already has one.

        Returns the play that ends up stored: the existing one if another
        request started it first, also when two requests arrive at once.
        """
        ...

    async def finish_play(
        self, challenge_id: uuid.UUID, play: Play
    ) -> FinishedPlay | None:
        """Store the answers and the score of a started play, and whether it beats
        the record of the player (``beats_record`` against the plays already
        stored).

        The record is read and the play stored one at a time per player, so two
        plays of the same player that finish at once never both beat the old record
        (review of PR #279).

        Returns None if the play was already finished (another request won).
        """
        ...

    async def stats(self, user_id: uuid.UUID) -> MinigameStats:
        """Return the totals of ``user_id`` (finished plays only)."""
        ...


class ChallengeAudience(Protocol):
    """Who can be challenged: users with a direct conversation (TG-65)."""

    async def can_challenge(
        self, challenger_id: uuid.UUID, opponent_id: uuid.UUID
    ) -> bool:
        """Whether both have a direct conversation and neither blocked the other."""
        ...


class ChallengeAnnouncer(Protocol):
    """Tells the two players about a challenge in their conversation (TG-97)."""

    async def challenge_sent(self, challenge: Challenge) -> None:
        """Post the challenge, from the challenger to the opponent."""
        ...

    async def result_ready(self, challenge: Challenge, sender_id: uuid.UUID) -> None:
        """Post the result of a complete challenge, from ``sender_id`` (the player
        who finished last) to the other one."""
        ...
