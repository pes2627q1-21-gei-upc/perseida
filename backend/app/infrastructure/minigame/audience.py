import uuid

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.infrastructure.direct_chat.tables import DirectConversationRow, UserBlockRow
from app.infrastructure.persistence.errors import database_session


class SqlChallengeAudience:
    """``ChallengeAudience`` over the tables of the direct chat (TG-65).

    Only reads them: the minigame does not change the conversations.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def can_challenge(
        self, challenger_id: uuid.UUID, opponent_id: uuid.UUID
    ) -> bool:
        # The pair of a conversation is stored ordered (user_a_id < user_b_id).
        user_a, user_b = sorted((challenger_id, opponent_id))
        conversation = exists().where(
            col(DirectConversationRow.user_a_id) == user_a,
            col(DirectConversationRow.user_b_id) == user_b,
        )
        blocked = exists().where(
            (
                (col(UserBlockRow.blocker_id) == challenger_id)
                & (col(UserBlockRow.blocked_id) == opponent_id)
            )
            | (
                (col(UserBlockRow.blocker_id) == opponent_id)
                & (col(UserBlockRow.blocked_id) == challenger_id)
            )
        )
        async with database_session(self._session_factory) as session:
            allowed = await session.scalar(select(conversation & ~blocked))
        return bool(allowed)
