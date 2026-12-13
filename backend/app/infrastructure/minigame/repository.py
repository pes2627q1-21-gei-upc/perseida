import uuid

from sqlalchemy import func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased
from sqlmodel import col

from app.domain.minigame.models import Challenge, Play
from app.domain.minigame.ports import FinishedPlay, MinigameStats
from app.domain.minigame.rules import beats_record
from app.infrastructure.minigame.tables import MinigameChallengeRow, MinigamePlayRow
from app.infrastructure.persistence.errors import database_session


def _play(row: MinigamePlayRow) -> Play:
    return Play(
        user_id=row.user_id,
        started_at=row.started_at,
        untimed=row.untimed,
        answers=None if row.answers is None else tuple(row.answers),
        score=row.score,
        timed_out=row.timed_out,
        finished_at=row.finished_at,
    )


class SqlChallengeRepository:
    """``ChallengeRepository`` on PostgreSQL. Each call uses its own session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def add(self, challenge: Challenge) -> None:
        async with database_session(self._session_factory) as session:
            session.add(
                MinigameChallengeRow(
                    id=challenge.id,
                    challenger_id=challenge.challenger_id,
                    opponent_id=challenge.opponent_id,
                    question_ids=list(challenge.question_ids),
                    created_at=challenge.created_at,
                )
            )
            await session.commit()

    async def get(self, challenge_id: uuid.UUID) -> Challenge | None:
        async with database_session(self._session_factory) as session:
            row = await session.get(MinigameChallengeRow, challenge_id)
            if row is None:
                return None
            plays = await session.scalars(
                select(MinigamePlayRow)
                .where(col(MinigamePlayRow.challenge_id) == challenge_id)
                .order_by(col(MinigamePlayRow.started_at), col(MinigamePlayRow.user_id))
            )
            return Challenge(
                id=row.id,
                challenger_id=row.challenger_id,
                opponent_id=row.opponent_id,
                question_ids=tuple(row.question_ids),
                created_at=row.created_at,
                plays=tuple(_play(play) for play in plays),
            )

    async def start_play(self, challenge_id: uuid.UUID, play: Play) -> Play:
        async with database_session(self._session_factory) as session:
            # ON CONFLICT DO NOTHING: of two requests at once, the first one wins
            # and both read the play that is stored.
            await session.execute(
                insert(MinigamePlayRow)
                .values(
                    challenge_id=challenge_id,
                    user_id=play.user_id,
                    started_at=play.started_at,
                    untimed=play.untimed,
                    timed_out=False,
                    record_beaten=False,
                )
                .on_conflict_do_nothing(index_elements=["challenge_id", "user_id"])
            )
            await session.commit()
            stored = await session.get(
                MinigamePlayRow, (challenge_id, play.user_id), populate_existing=True
            )
            if stored is None:  # pragma: no cover - the row was just written
                raise LookupError(f"No play of {play.user_id} in {challenge_id}")
            return _play(stored)

    async def finish_play(
        self, challenge_id: uuid.UUID, play: Play
    ) -> FinishedPlay | None:
        async with database_session(self._session_factory) as session:
            # One play of the player at a time, until the commit: the record read
            # here cannot change before this play is stored.
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
                {"key": f"minigame-record:{play.user_id}"},
            )
            previous_best = await session.scalar(
                select(func.max(col(MinigamePlayRow.score))).where(
                    col(MinigamePlayRow.user_id) == play.user_id,
                    col(MinigamePlayRow.finished_at).is_not(None),
                )
            )
            record_beaten = beats_record(previous_best, play.score or 0)
            # Only a play that is not finished yet: of two requests at once,
            # the second one updates nothing.
            result = await session.execute(
                update(MinigamePlayRow)
                .where(
                    col(MinigamePlayRow.challenge_id) == challenge_id,
                    col(MinigamePlayRow.user_id) == play.user_id,
                    col(MinigamePlayRow.finished_at).is_(None),
                )
                .values(
                    answers=list(play.answers or ()),
                    score=play.score,
                    timed_out=play.timed_out,
                    record_beaten=record_beaten,
                    finished_at=play.finished_at,
                )
                .returning(col(MinigamePlayRow.user_id))
            )
            updated = result.first() is not None
            await session.commit()
        if not updated:
            return None
        return FinishedPlay(previous_best=previous_best, record_beaten=record_beaten)

    async def stats(self, user_id: uuid.UUID) -> MinigameStats:
        mine = aliased(MinigamePlayRow)
        other = aliased(MinigamePlayRow)
        finished = col(mine.finished_at).is_not(None)
        async with database_session(self._session_factory) as session:
            played, best, beaten = (
                await session.execute(
                    select(
                        func.count(),
                        func.max(col(mine.score)),
                        func.count().filter(col(mine.record_beaten)),
                    ).where(col(mine.user_id) == user_id, finished)
                )
            ).one()
            # Won: both finished and my score is higher than the other's.
            won = await session.scalar(
                select(func.count())
                .select_from(mine)
                .join(
                    other,
                    (col(other.challenge_id) == col(mine.challenge_id))
                    & (col(other.user_id) != col(mine.user_id)),
                )
                .where(
                    col(mine.user_id) == user_id,
                    finished,
                    col(other.finished_at).is_not(None),
                    col(mine.score) > col(other.score),
                )
            )
            sent = await session.scalar(
                select(func.count()).where(
                    col(MinigameChallengeRow.challenger_id) == user_id
                )
            )
        return MinigameStats(
            played=played,
            won=won or 0,
            records_beaten=beaten,
            challenges_sent=sent or 0,
            best_score=best,
        )
