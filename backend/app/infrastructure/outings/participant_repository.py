import uuid
from collections.abc import Iterable
from datetime import datetime

from sqlalchemy import delete, exists, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.infrastructure.outings.tables import OutingParticipantRow


class SqlOutingParticipantRepository:
    """``OutingParticipants`` on PostgreSQL (TG-668); each call is its own
    transaction."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def add(
        self, user_id: uuid.UUID, outing_id: uuid.UUID, joined_at: datetime
    ) -> bool:
        # ON CONFLICT keeps the first join, also when two requests insert the same
        # pair at once: only one of them gets the row back.
        statement = (
            insert(OutingParticipantRow)
            .values(user_id=user_id, outing_id=outing_id, joined_at=joined_at)
            .on_conflict_do_nothing(index_elements=["outing_id", "user_id"])
            .returning(col(OutingParticipantRow.user_id))
        )
        async with self._session_factory() as session:
            inserted = await session.scalar(statement)
            await session.commit()
        return inserted is not None

    async def remove(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> None:
        statement = delete(OutingParticipantRow).where(
            col(OutingParticipantRow.user_id) == user_id,
            col(OutingParticipantRow.outing_id) == outing_id,
        )
        async with self._session_factory() as session:
            await session.execute(statement)
            await session.commit()

    async def is_participant(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> bool:
        statement = select(
            exists().where(
                col(OutingParticipantRow.user_id) == user_id,
                col(OutingParticipantRow.outing_id) == outing_id,
            )
        )
        async with self._session_factory() as session:
            return bool(await session.scalar(statement))

    async def participating(
        self, user_id: uuid.UUID, outing_ids: Iterable[uuid.UUID]
    ) -> set[uuid.UUID]:
        ids = set(outing_ids)
        if not ids:
            return set()
        statement = select(col(OutingParticipantRow.outing_id)).where(
            col(OutingParticipantRow.user_id) == user_id,
            col(OutingParticipantRow.outing_id).in_(ids),
        )
        async with self._session_factory() as session:
            return set((await session.scalars(statement)).all())
