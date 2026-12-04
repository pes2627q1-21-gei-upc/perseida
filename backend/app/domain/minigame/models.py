"""Minigame of astronomy to challenge a friend (TG-97).

Two players answer the same round of ``ROUND_SIZE`` questions; the server keeps the
round, the start of each play and the score, so the app never computes the score.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.domain.shared.errors import (
    BusinessRuleViolation,
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.domain.shared.language import Language
from app.domain.shared.text import clean_text

ROUND_SIZE = 10
OPTION_COUNT = 4
TEXT_MAX_LENGTH = 500
# The minute of a timed play, and a margin for the network before the answers
# arrive; answers later than both score zero.
TIME_LIMIT = timedelta(seconds=60)
TIME_GRACE = timedelta(seconds=5)
# A challenge both players have not finished is over after this long.
CHALLENGE_TTL = timedelta(hours=48)

MINIGAME_CANNOT_CHALLENGE_SELF = "MINIGAME_CANNOT_CHALLENGE_SELF"
MINIGAME_CHALLENGE_NOT_FOUND = "MINIGAME_CHALLENGE_NOT_FOUND"
MINIGAME_CHALLENGE_EXPIRED = "MINIGAME_CHALLENGE_EXPIRED"
MINIGAME_ALREADY_PLAYED = "MINIGAME_ALREADY_PLAYED"
MINIGAME_NOT_STARTED = "MINIGAME_NOT_STARTED"
MINIGAME_ANSWERS_INVALID = "MINIGAME_ANSWERS_INVALID"


class MinigameTopic(StrEnum):
    """What a question asks to identify."""

    CONSTELLATION = "constellation"
    PLANET = "planet"
    PHENOMENON = "phenomenon"


class MinigameTranslation(BaseModel):
    """Texts of a minigame question in one language."""

    model_config = ConfigDict(frozen=True)

    statement: str
    options: tuple[str, str, str, str]

    @field_validator("statement")
    @classmethod
    def _require_text(cls, value: str) -> str:
        cleaned = clean_text(value, TEXT_MAX_LENGTH)
        if cleaned is None:
            raise ValidationError("MINIGAME_TEXT_EMPTY", "Question text is empty")
        return cleaned

    @field_validator("options")
    @classmethod
    def _require_distinct_options(
        cls, value: tuple[str, str, str, str]
    ) -> tuple[str, str, str, str]:
        cleaned = tuple(clean_text(option, TEXT_MAX_LENGTH) for option in value)
        if any(option is None for option in cleaned):
            raise ValidationError("MINIGAME_TEXT_EMPTY", "An option is empty")
        if len(set(cleaned)) != OPTION_COUNT:
            raise ValidationError(
                "MINIGAME_OPTIONS_DUPLICATED", "The options must be different"
            )
        return cleaned  # type: ignore[return-value]


class MinigameQuestion(BaseModel):
    """A question of the bank, with the right answer at the same position in every
    language."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    topic: MinigameTopic
    correct_option: int = Field(ge=0, lt=OPTION_COUNT)
    translations: dict[Language, MinigameTranslation]

    @field_validator("translations")
    @classmethod
    def _require_every_language(
        cls, value: dict[Language, MinigameTranslation]
    ) -> dict[Language, MinigameTranslation]:
        if set(value) != set(Language):
            raise ValidationError(
                "MINIGAME_TRANSLATION_MISSING",
                "A question needs a translation for every language",
            )
        return value

    def in_language(self, language: Language) -> MinigameTranslation:
        return self.translations[language]

    def is_correct(self, option: int | None) -> bool:
        return option == self.correct_option


class Play(BaseModel):
    """The play of one player: started when the round is given, finished when the
    answers arrive."""

    model_config = ConfigDict(frozen=True)

    user_id: uuid.UUID
    started_at: datetime
    untimed: bool
    answers: tuple[int | None, ...] | None = None
    score: int | None = None
    timed_out: bool = False
    finished_at: datetime | None = None

    @property
    def finished(self) -> bool:
        return self.finished_at is not None


class ChallengeResult(BaseModel):
    """The scores of both players and the winner (None for a draw)."""

    model_config = ConfigDict(frozen=True)

    scores: dict[uuid.UUID, int]
    winner_id: uuid.UUID | None

    @property
    def is_draw(self) -> bool:
        return self.winner_id is None


class Challenge(BaseModel):
    """A challenge between two users of a direct conversation, with its round."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    challenger_id: uuid.UUID
    opponent_id: uuid.UUID
    question_ids: tuple[uuid.UUID, ...]
    created_at: datetime
    plays: tuple[Play, ...] = ()

    @field_validator("question_ids")
    @classmethod
    def _require_a_full_round(
        cls, value: tuple[uuid.UUID, ...]
    ) -> tuple[uuid.UUID, ...]:
        if len(value) != ROUND_SIZE or len(set(value)) != ROUND_SIZE:
            raise ValidationError(
                "MINIGAME_ROUND_INVALID",
                f"A round has {ROUND_SIZE} different questions",
            )
        return value

    @classmethod
    def create(
        cls,
        *,
        challenge_id: uuid.UUID,
        challenger_id: uuid.UUID,
        opponent_id: uuid.UUID,
        question_ids: Sequence[uuid.UUID],
        at: datetime,
    ) -> Self:
        """Build a new challenge of ``challenger_id`` to ``opponent_id``.

        Raises:
            BusinessRuleViolation: MINIGAME_CANNOT_CHALLENGE_SELF if they are the
                same user.
        """
        if challenger_id == opponent_id:
            raise BusinessRuleViolation(
                MINIGAME_CANNOT_CHALLENGE_SELF, "Nobody can challenge themselves"
            )
        return cls(
            id=challenge_id,
            challenger_id=challenger_id,
            opponent_id=opponent_id,
            question_ids=tuple(question_ids),
            created_at=at,
        )

    @property
    def expires_at(self) -> datetime:
        return self.created_at + CHALLENGE_TTL

    @property
    def is_complete(self) -> bool:
        return len(self.plays) == 2 and all(play.finished for play in self.plays)

    def is_participant(self, user_id: uuid.UUID) -> bool:
        return user_id in (self.challenger_id, self.opponent_id)

    def is_expired(self, now: datetime) -> bool:
        return not self.is_complete and now >= self.expires_at

    def play_of(self, user_id: uuid.UUID) -> Play | None:
        return next((play for play in self.plays if play.user_id == user_id), None)

    def start(self, user_id: uuid.UUID, *, at: datetime, untimed: bool) -> Self:
        """Give the round to ``user_id``: the play starts now.

        Asking again before answering keeps the first start (and its mode), so
        reloading the round gives no extra time.

        Raises:
            NotFoundError: MINIGAME_CHALLENGE_NOT_FOUND if the user is not one of
                the players.
            ConflictError: MINIGAME_ALREADY_PLAYED if the user already answered;
                MINIGAME_CHALLENGE_EXPIRED if the challenge is over.
        """
        self._require_participant(user_id)
        play = self.play_of(user_id)
        if play is not None:
            if play.finished:
                raise ConflictError(MINIGAME_ALREADY_PLAYED, "Already played")
            return self
        if self.is_expired(at):
            raise ConflictError(MINIGAME_CHALLENGE_EXPIRED, "The challenge is over")
        new_play = Play(user_id=user_id, started_at=at, untimed=untimed)
        return self.model_copy(update={"plays": (*self.plays, new_play)})

    def finish(
        self,
        user_id: uuid.UUID,
        answers: Sequence[int | None],
        questions: Mapping[uuid.UUID, MinigameQuestion],
        *,
        at: datetime,
    ) -> Self:
        """Score the answers of ``user_id``, one per question of the round in its
        order (None for an unanswered one).

        Answers later than the minute and its margin of a timed play score zero.

        Raises:
            NotFoundError: MINIGAME_CHALLENGE_NOT_FOUND if the user is not a player.
            ConflictError: MINIGAME_NOT_STARTED without the round given first;
                MINIGAME_ALREADY_PLAYED if the user already answered.
            ValidationError: MINIGAME_ANSWERS_INVALID if there is not one answer
                per question, or one is not an option.
        """
        self._require_participant(user_id)
        play = self.play_of(user_id)
        if play is None:
            raise ConflictError(MINIGAME_NOT_STARTED, "The round was not given")
        if play.finished:
            raise ConflictError(MINIGAME_ALREADY_PLAYED, "Already played")
        answers = tuple(answers)
        if len(answers) != ROUND_SIZE or any(
            answer is not None and not 0 <= answer < OPTION_COUNT for answer in answers
        ):
            raise ValidationError(
                MINIGAME_ANSWERS_INVALID,
                f"One answer per question, each 0..{OPTION_COUNT - 1} or none",
            )
        timed_out = not play.untimed and at > play.started_at + TIME_LIMIT + TIME_GRACE
        score = (
            0
            if timed_out
            else sum(
                questions[question_id].is_correct(answer)
                for question_id, answer in zip(self.question_ids, answers, strict=True)
            )
        )
        finished = play.model_copy(
            update={
                "answers": answers,
                "score": score,
                "timed_out": timed_out,
                "finished_at": at,
            }
        )
        plays = tuple(finished if p.user_id == user_id else p for p in self.plays)
        return self.model_copy(update={"plays": plays})

    def result(self) -> ChallengeResult | None:
        """The scores and the winner once both have played; None before."""
        if not self.is_complete:
            return None
        scores = {play.user_id: play.score or 0 for play in self.plays}
        challenger, opponent = scores[self.challenger_id], scores[self.opponent_id]
        winner = (
            None
            if challenger == opponent
            else self.challenger_id
            if challenger > opponent
            else self.opponent_id
        )
        return ChallengeResult(scores=scores, winner_id=winner)

    def _require_participant(self, user_id: uuid.UUID) -> None:
        if not self.is_participant(user_id):
            # Not 403: someone else must not learn that the challenge exists.
            raise NotFoundError(MINIGAME_CHALLENGE_NOT_FOUND, "No such challenge")
