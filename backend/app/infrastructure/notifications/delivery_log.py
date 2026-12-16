import uuid

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.notifications.models import LeadTime
from app.domain.notifications.reminders import DeliveryStatus
from app.infrastructure.notifications.tables import EventNotificationDeliveryRow

_Row = EventNotificationDeliveryRow


class SqlReminderDeliveryLog:
    """The reminders handled, in PostgreSQL. Each call uses its own session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def recorded(self, event_id: uuid.UUID) -> dict[uuid.UUID, set[LeadTime]]:
        async with self._session_factory() as session:
            result = await session.execute(
                select(col(_Row.user_id), col(_Row.lead_time)).where(
                    col(_Row.event_id) == event_id
                )
            )
            recorded: dict[uuid.UUID, set[LeadTime]] = {}
            for user_id, lead_time in result:
                recorded.setdefault(user_id, set()).add(LeadTime(lead_time))
            return recorded

    async def claim(
        self,
        user_id: uuid.UUID,
        event_id: uuid.UUID,
        lead_time: LeadTime,
        status: DeliveryStatus,
    ) -> bool:
        # ON CONFLICT DO NOTHING: of two concurrent claims only one gets a row back.
        statement = (
            insert(_Row)
            .values(
                id=uuid.uuid7(),
                user_id=user_id,
                event_id=event_id,
                lead_time=lead_time.value,
                status=status.value,
            )
            .on_conflict_do_nothing(index_elements=["user_id", "event_id", "lead_time"])
            .returning(col(_Row.id))
        )
        async with self._session_factory() as session:
            inserted = (await session.execute(statement)).scalar_one_or_none()
            await session.commit()
            return inserted is not None

    async def mark_failed(
        self, user_id: uuid.UUID, event_id: uuid.UUID, lead_time: LeadTime
    ) -> None:
        async with self._session_factory() as session:
            await session.execute(
                update(_Row)
                .where(
                    col(_Row.user_id) == user_id,
                    col(_Row.event_id) == event_id,
                    col(_Row.lead_time) == lead_time.value,
                )
                .values(status=DeliveryStatus.FAILED.value)
            )
            await session.commit()
