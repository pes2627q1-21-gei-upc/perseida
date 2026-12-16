import logging
import random
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum

from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import ExternalServiceError, RateLimitedError
from app.domain.minigame.models import (
    MINIGAME_ALREADY_PLAYED,
    MINIGAME_CHALLENGE_NOT_FOUND,
    TIME_LIMIT,
    Challenge,
    ChallengeResult,
    Play,
)
from app.domain.minigame.ports import (
    ChallengeAnnouncer,
    ChallengeAudience,
    ChallengeRepository,
    MinigameQuestionBank,
)
from app.domain.minigame.rules import pick_round
from app.domain.shared.errors import BusinessRuleViolation, ConflictError, NotFoundError
from app.domain.shared.language import Language
from app.domain.shared.ports import ActivityLog, SendRateLimiter

MINIGAME_NO_CONVERSATION = "MINIGAME_NO_CONVERSATION"

logger = logging.getLogger(__name__)

# Activities of the achievements engine (TG-58); the value is the user's total.
MINIGAME_PLAYED = "minigame_played"
MINIGAME_WON = "minigame_won"
MINIGAME_RECORD_BEATEN = "minigame_record_beaten"
MINIGAME_CHALLENGE_SENT = "minigame_challenge_sent"


class ChallengeStatus(StrEnum):
    """Where a challenge stands for one of its players."""

    TO_PLAY = "to_play"
    WAITING = "waiting"
    COMPLETE = "complete"
    EXPIRED = "expired"


@dataclass(frozen=True)
class ChallengeView:
    challenge: Challenge
    status: ChallengeStatus
    my_play: Play | None
    result: ChallengeResult | None


@dataclass(frozen=True)
class RoundQuestion:
    statement: str
    options: tuple[str, str, str, str]


@dataclass(frozen=True)
class Round:
    challenge_id: uuid.UUID
    language: Language
    questions: list[RoundQuestion]
    started_at: datetime
    untimed: bool
    # When the server gave the round: the app counts down from ``seconds_left``,
    # not from the clock of the phone, which may be wrong (review of PR #285).
    served_at: datetime

    @property
    def deadline(self) -> datetime | None:
        """When the minute of a timed play ends; None without time limit."""
        return None if self.untimed else self.started_at + TIME_LIMIT

    @property
    def seconds_left(self) -> float | None:
        """Seconds of the minute left when the round was served; None untimed."""
        if self.deadline is None:
            return None
        return max(0.0, (self.deadline - self.served_at).total_seconds())


@dataclass(frozen=True)
class PlayOutcome:
    challenge: Challenge
    play: Play
    correct_options: tuple[int, ...]
    best_score: int | None
    record_beaten: bool
    result: ChallengeResult | None


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _play_of(challenge: Challenge, user_id: uuid.UUID) -> Play:
    # Right after ``start`` or ``finish`` of ``user_id``, its play is there.
    return next(play for play in challenge.plays if play.user_id == user_id)


class MinigameService:
    """Challenges between two users of a direct conversation (TG-97).

    The server builds the round, keeps the start of each play and scores the
    answers; the app only shows the questions and sends the chosen options.
    """

    def __init__(
        self,
        bank: MinigameQuestionBank,
        challenges: ChallengeRepository,
        audience: ChallengeAudience,
        activity_log: ActivityLog,
        *,
        announcer: ChallengeAnnouncer,
        limiter: SendRateLimiter | None = None,
        clock: Callable[[], datetime] = _utc_now,
        rng: random.Random | None = None,
        new_id: Callable[[], uuid.UUID] = uuid.uuid7,
    ) -> None:
        self._bank = bank
        self._challenges = challenges
        self._audience = audience
        self._activity_log = activity_log
        self._announcer = announcer
        self._limiter = limiter
        self._clock = clock
        self._rng = rng or random.SystemRandom()
        self._new_id = new_id

    async def challenge(
        self, challenger_id: uuid.UUID, opponent_id: uuid.UUID
    ) -> ChallengeView:
        """Create a challenge of ``challenger_id`` to ``opponent_id`` with a new round.

        Raises:
            BusinessRuleViolation: MINIGAME_CANNOT_CHALLENGE_SELF for oneself;
                MINIGAME_NO_CONVERSATION without a direct conversation between
                them, or if one blocked the other.
            RateLimitedError: RATE_LIMITED after too many challenges in a row.
        """
        challenge = Challenge.create(
            challenge_id=self._new_id(),
            challenger_id=challenger_id,
            opponent_id=opponent_id,
            question_ids=pick_round(self._bank.topics(), self._rng),
            at=self._clock(),
        )
        if not await self._audience.can_challenge(challenger_id, opponent_id):
            raise BusinessRuleViolation(
                MINIGAME_NO_CONVERSATION, "Only users who talk can challenge each other"
            )
        await self._check_challenge_rate(challenger_id)
        await self._challenges.add(challenge)
        # Stored: from here on nothing fails the request (review of PR #279).
        await self._after_commit(self._record_challenge(challenger_id), challenge)
        await self._after_commit(self._announcer.challenge_sent(challenge), challenge)
        return self._view(challenge, challenger_id)

    async def get(self, user_id: uuid.UUID, challenge_id: uuid.UUID) -> ChallengeView:
        """Return the challenge as ``user_id`` sees it.

        Its messages in the chat are posted again (each one only once): one that
        could not be posted when the challenge was created or finished gets there
        now. The achievements of ``user_id`` are brought up to date too, in case
        reporting them failed then (review of PR #279).

        Raises:
            NotFoundError: MINIGAME_CHALLENGE_NOT_FOUND if it does not exist or
                the user is not one of the players.
        """
        challenge = await self._load(user_id, challenge_id)
        view = self._view(challenge, user_id)
        if view.status is not ChallengeStatus.EXPIRED:
            await self._after_commit(
                self._announcer.challenge_sent(challenge), challenge
            )
        if view.result is not None:
            await self._after_commit(
                self._announcer.result_ready(challenge, _last_player(challenge)),
                challenge,
            )
        await self._after_commit(self._catch_up(user_id), challenge)
        return view

    async def start(
        self,
        user_id: uuid.UUID,
        challenge_id: uuid.UUID,
        *,
        language: Language,
        untimed: bool,
    ) -> Round:
        """Give the round to ``user_id`` in ``language``, without the answers.

        Asking again before answering gives the same round and the same start.

        Raises:
            NotFoundError: MINIGAME_CHALLENGE_NOT_FOUND (see ``get``).
            ConflictError: MINIGAME_ALREADY_PLAYED or MINIGAME_CHALLENGE_EXPIRED.
        """
        challenge = await self._load(user_id, challenge_id)
        now = self._clock()
        started = challenge.start(user_id, at=now, untimed=untimed)
        play = _play_of(started, user_id)
        if challenge.play_of(user_id) is None:
            play = await self._challenges.start_play(challenge_id, play)
        questions = self._bank.get_many(challenge.question_ids)
        return Round(
            challenge_id=challenge_id,
            language=language,
            questions=[
                RoundQuestion(
                    statement=questions[qid].in_language(language).statement,
                    options=questions[qid].in_language(language).options,
                )
                for qid in challenge.question_ids
            ],
            started_at=play.started_at,
            untimed=play.untimed,
            served_at=now,
        )

    async def answer(
        self,
        user_id: uuid.UUID,
        challenge_id: uuid.UUID,
        answers: Sequence[int | None],
    ) -> PlayOutcome:
        """Score the answers of ``user_id`` and report the activity.

        Raises:
            NotFoundError: MINIGAME_CHALLENGE_NOT_FOUND (see ``get``).
            ConflictError: MINIGAME_NOT_STARTED or MINIGAME_ALREADY_PLAYED.
            ValidationError: MINIGAME_ANSWERS_INVALID.
        """
        challenge = await self._load(user_id, challenge_id)
        questions = self._bank.get_many(challenge.question_ids)
        finished = challenge.finish(user_id, answers, questions, at=self._clock())
        play = _play_of(finished, user_id)
        # The record is decided where the play is stored, one play of the player at
        # a time (review of PR #279).
        stored = await self._challenges.finish_play(challenge_id, play)
        if stored is None:
            raise ConflictError(MINIGAME_ALREADY_PLAYED, "Already played")
        score = play.score or 0
        best = (
            score if stored.previous_best is None else max(stored.previous_best, score)
        )
        # Stored: from here on nothing fails the request. Read again: the other
        # player may have finished at the same time.
        current = await self._reread(finished)
        result = current.result()
        await self._after_commit(
            self._record_play(user_id, stored.record_beaten, result), current
        )
        if result is not None:
            await self._after_commit(
                self._announcer.result_ready(current, _last_player(current)), current
            )
        return PlayOutcome(
            challenge=current,
            play=play,
            correct_options=tuple(
                questions[qid].correct_option for qid in challenge.question_ids
            ),
            best_score=best,
            record_beaten=stored.record_beaten,
            result=result,
        )

    async def best_score(self, user_id: uuid.UUID) -> int | None:
        """The personal record of ``user_id`` (None before the first play)."""
        return (await self._challenges.stats(user_id)).best_score

    async def _after_commit(self, step: Awaitable[None], challenge: Challenge) -> None:
        # The challenge or the play is already stored: what comes after must not fail
        # the request, or a retry would create a second challenge or answer
        # MINIGAME_ALREADY_PLAYED. Both are safe to repeat: a message is posted
        # again when the challenge is read (once each), and the activities carry the
        # user's totals, so the next one brings the achievements up to date.
        try:
            await step
        except ExternalServiceError:
            logger.warning(
                "A step after storing minigame challenge %s failed; it is done again "
                "later",
                challenge.id,
                exc_info=True,
            )

    async def _reread(self, finished: Challenge) -> Challenge:
        try:
            return await self._challenges.get(finished.id) or finished
        except ExternalServiceError:
            logger.warning(
                "Could not read minigame challenge %s again", finished.id, exc_info=True
            )
            return finished

    async def _check_challenge_rate(self, challenger_id: uuid.UUID) -> None:
        # Each challenge posts a message and sends a push (review of PR #279). Fail
        # open, as the post writes: Redis is only a cache (ADR-0005).
        if self._limiter is None:
            return
        try:
            allowed = await self._limiter.hit(challenger_id)
        except ExternalServiceError:
            logger.warning(
                "Minigame challenge rate limiter unavailable; allowing the challenge",
                exc_info=True,
            )
            return
        if not allowed:
            raise RateLimitedError(RATE_LIMITED)

    async def _catch_up(self, user_id: uuid.UUID) -> None:
        # The activities carry the user's totals, so reporting them again unlocks
        # only what a failed report missed. A total of zero unlocks nothing.
        stats = await self._challenges.stats(user_id)
        totals = (
            (MINIGAME_CHALLENGE_SENT, stats.challenges_sent),
            (MINIGAME_PLAYED, stats.played),
            (MINIGAME_RECORD_BEATEN, stats.records_beaten),
            (MINIGAME_WON, stats.won),
        )
        for activity, total in totals:
            if total > 0:
                await self._activity_log.record(user_id, activity, total)

    async def _record_challenge(self, challenger_id: uuid.UUID) -> None:
        stats = await self._challenges.stats(challenger_id)
        await self._activity_log.record(
            challenger_id, MINIGAME_CHALLENGE_SENT, stats.challenges_sent
        )

    async def _record_play(
        self,
        user_id: uuid.UUID,
        record_beaten: bool,
        result: ChallengeResult | None,
    ) -> None:
        stats = await self._challenges.stats(user_id)
        await self._activity_log.record(user_id, MINIGAME_PLAYED, stats.played)
        if record_beaten:
            await self._activity_log.record(
                user_id, MINIGAME_RECORD_BEATEN, stats.records_beaten
            )
        if result is not None and result.winner_id is not None:
            winner = await self._challenges.stats(result.winner_id)
            await self._activity_log.record(result.winner_id, MINIGAME_WON, winner.won)

    async def _load(self, user_id: uuid.UUID, challenge_id: uuid.UUID) -> Challenge:
        challenge = await self._challenges.get(challenge_id)
        if challenge is None or not challenge.is_participant(user_id):
            raise NotFoundError(MINIGAME_CHALLENGE_NOT_FOUND, "No such challenge")
        return challenge

    def _view(self, challenge: Challenge, user_id: uuid.UUID) -> ChallengeView:
        my_play = challenge.play_of(user_id)
        result = challenge.result()
        if result is not None:
            status = ChallengeStatus.COMPLETE
        elif challenge.is_expired(self._clock()):
            status = ChallengeStatus.EXPIRED
        elif my_play is not None and my_play.finished:
            status = ChallengeStatus.WAITING
        else:
            status = ChallengeStatus.TO_PLAY
        return ChallengeView(
            challenge=challenge, status=status, my_play=my_play, result=result
        )


def _last_player(challenge: Challenge) -> uuid.UUID:
    """The player who finished last, who posts the result: the same one for both
    requests if they finish at once, so the message is not posted twice."""
    last = max(
        challenge.plays,
        key=lambda p: (p.finished_at or challenge.created_at, str(p.user_id)),
    )
    return last.user_id
