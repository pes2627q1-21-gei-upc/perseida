"""The totals the achievements read (TG-862), counted where each activity is stored."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.achievements.models import AchievementKind
from app.domain.direct_chat.models import DirectMessageKind
from app.infrastructure.achievements.tables import UserActivityRow
from app.infrastructure.chat.tables import ChatMessageRow
from app.infrastructure.direct_chat.tables import DirectMessageRow
from app.infrastructure.events.tables import EventSubscriptionRow
from app.infrastructure.minigame.repository import SqlChallengeRepository
from app.infrastructure.persistence.errors import database_session
from app.infrastructure.quiz.tables import QuizAnswerRow


class SqlActivityTotals:
    """``ActivityTotals`` on PostgreSQL: one query for the quiz, the subscriptions,
    the messages and the journal, plus the stats of the minigame."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory
        self._minigame = SqlChallengeRepository(session_factory)

    async def of(self, user_id: uuid.UUID) -> dict[AchievementKind, int]:
        quizzes = select(func.count()).where(col(QuizAnswerRow.user_id) == user_id)
        perfect = quizzes.where(col(QuizAnswerRow.correct))
        subscriptions = select(func.count()).where(
            col(EventSubscriptionRow.user_id) == user_id
        )
        chat = select(func.count()).where(col(ChatMessageRow.author_id) == user_id)
        # Only what the user wrote: the minigame posts its own messages.
        direct = select(func.count()).where(
            col(DirectMessageRow.sender_id) == user_id,
            col(DirectMessageRow.kind) == DirectMessageKind.TEXT,
        )
        mine = select(func.count()).where(col(UserActivityRow.user_id) == user_id)
        exported = mine.where(
            col(UserActivityRow.activity) == AchievementKind.EVENT_EXPORTED
        )
        shared = mine.where(
            col(UserActivityRow.activity) == AchievementKind.ACHIEVEMENT_SHARED
        )
        statement = select(
            quizzes.scalar_subquery(),
            perfect.scalar_subquery(),
            subscriptions.scalar_subquery(),
            chat.scalar_subquery() + direct.scalar_subquery(),
            exported.scalar_subquery(),
            shared.scalar_subquery(),
        )
        async with database_session(self._session_factory) as session:
            row = (await session.execute(statement)).one()
        completed, perfect_count, subscribed, sent, exports, shares = row
        minigame = await self._minigame.stats(user_id)
        return {
            AchievementKind.QUIZ_COMPLETED: completed,
            AchievementKind.QUIZ_PERFECT: perfect_count,
            AchievementKind.EVENT_SUBSCRIPTION: subscribed,
            AchievementKind.MESSAGE_SENT: sent,
            AchievementKind.EVENT_EXPORTED: exports,
            AchievementKind.ACHIEVEMENT_SHARED: shares,
            AchievementKind.MINIGAME_PLAYED: minigame.played,
            AchievementKind.MINIGAME_WON: minigame.won,
            AchievementKind.MINIGAME_RECORD_BEATEN: minigame.records_beaten,
            AchievementKind.MINIGAME_CHALLENGE_SENT: minigame.challenges_sent,
        }


class SqlActivityJournal:
    """``ActivityJournal`` on PostgreSQL: one row per (user, activity, subject)."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def add(
        self, user_id: uuid.UUID, activity: AchievementKind, subject_id: uuid.UUID
    ) -> None:
        statement = (
            insert(UserActivityRow)
            .values(user_id=user_id, activity=activity, subject_id=subject_id)
            .on_conflict_do_nothing(
                index_elements=["user_id", "activity", "subject_id"]
            )
        )
        async with database_session(self._session_factory) as session:
            await session.execute(statement)
            await session.commit()
