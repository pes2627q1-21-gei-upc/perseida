import uuid
from collections.abc import Iterable, Sequence

from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.minigame.models import Challenge, MinigameQuestion, MinigameTopic, Play
from app.domain.minigame.ports import FinishedPlay, MinigameStats
from app.domain.minigame.rules import beats_record


class FakeQuestionBank:
    """In-memory ``MinigameQuestionBank``."""

    def __init__(self, questions: Iterable[MinigameQuestion]) -> None:
        self.questions = {question.id: question for question in questions}

    def topics(self) -> dict[uuid.UUID, MinigameTopic]:
        return {qid: question.topic for qid, question in self.questions.items()}

    def get_many(
        self, question_ids: Sequence[uuid.UUID]
    ) -> dict[uuid.UUID, MinigameQuestion]:
        missing = [qid for qid in question_ids if qid not in self.questions]
        if missing:
            raise LookupError(f"Not in the bank: {missing}")
        return {qid: self.questions[qid] for qid in question_ids}


class InMemoryChallengeRepository:
    """In-memory ``ChallengeRepository``; ``stats`` counts as the SQL one does."""

    def __init__(self) -> None:
        self.challenges: dict[uuid.UUID, Challenge] = {}
        self.records_beaten: dict[tuple[uuid.UUID, uuid.UUID], bool] = {}

    async def add(self, challenge: Challenge) -> None:
        self.challenges[challenge.id] = challenge

    async def get(self, challenge_id: uuid.UUID) -> Challenge | None:
        return self.challenges.get(challenge_id)

    async def start_play(self, challenge_id: uuid.UUID, play: Play) -> Play:
        challenge = self.challenges[challenge_id]
        existing = challenge.play_of(play.user_id)
        if existing is not None:
            return existing
        self.challenges[challenge_id] = challenge.model_copy(
            update={"plays": (*challenge.plays, play)}
        )
        return play

    async def finish_play(
        self, challenge_id: uuid.UUID, play: Play
    ) -> FinishedPlay | None:
        challenge = self.challenges[challenge_id]
        stored = challenge.play_of(play.user_id)
        if stored is None or stored.finished:
            return None
        # Like the real one: the record is read when the play is stored.
        previous_best = (await self.stats(play.user_id)).best_score
        record_beaten = beats_record(previous_best, play.score or 0)
        plays = tuple(play if p.user_id == play.user_id else p for p in challenge.plays)
        self.challenges[challenge_id] = challenge.model_copy(update={"plays": plays})
        self.records_beaten[(challenge_id, play.user_id)] = record_beaten
        return FinishedPlay(previous_best=previous_best, record_beaten=record_beaten)

    async def stats(self, user_id: uuid.UUID) -> MinigameStats:
        scores: list[int] = []
        won = 0
        for challenge in self.challenges.values():
            mine = challenge.play_of(user_id)
            if mine is None or not mine.finished:
                continue
            scores.append(mine.score or 0)
            result = challenge.result()
            if result is not None and result.winner_id == user_id:
                won += 1
        return MinigameStats(
            played=len(scores),
            won=won,
            records_beaten=sum(
                beaten
                for (_, uid), beaten in self.records_beaten.items()
                if uid == user_id
            ),
            challenges_sent=sum(
                c.challenger_id == user_id for c in self.challenges.values()
            ),
            best_score=max(scores, default=None),
        )


class FakeChallengeAudience:
    """``ChallengeAudience`` that allows the pairs it was given, in any order."""

    def __init__(self, *pairs: tuple[uuid.UUID, uuid.UUID]) -> None:
        self.pairs = {frozenset(pair) for pair in pairs}

    async def can_challenge(
        self, challenger_id: uuid.UUID, opponent_id: uuid.UUID
    ) -> bool:
        return frozenset((challenger_id, opponent_id)) in self.pairs


class RecordingAnnouncer:
    """``ChallengeAnnouncer`` that records what it was told; with ``fails`` the chat
    is unavailable and nothing is recorded."""

    def __init__(self, *, fails: bool = False) -> None:
        self.fails = fails
        self.sent: list[Challenge] = []
        self.results: list[tuple[Challenge, uuid.UUID]] = []

    async def challenge_sent(self, challenge: Challenge) -> None:
        if self.fails:
            raise ExternalServiceError(DATABASE_UNAVAILABLE)
        self.sent.append(challenge)

    async def result_ready(self, challenge: Challenge, sender_id: uuid.UUID) -> None:
        if self.fails:
            raise ExternalServiceError(DATABASE_UNAVAILABLE)
        self.results.append((challenge, sender_id))
