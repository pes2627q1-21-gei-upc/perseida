from datetime import date

from sqlalchemy import exists, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.apod.ports import ApodProvider
from app.domain.notifications.daily_image import Recipient
from app.domain.shared.language import Language
from app.infrastructure.devices.tables import DeviceRegistrationRow
from app.infrastructure.notifications.tables import (
    DailyImageNoticeRow,
    NotificationPreferenceRow,
)
from app.infrastructure.users.tables import UserRow


class ApodDailyImageSource:
    """``DailyImageSource`` over the provider of the APOD."""

    def __init__(self, provider: ApodProvider) -> None:
        self._provider = provider

    async def latest_date(self) -> date:
        return (await self._provider.get_today()).apod_date


class SqlDailyImageAudience:
    """``DailyImageAudience`` in one query. Each call uses its own session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def recipients(self) -> list[Recipient]:
        user_id = col(UserRow.id)
        has_device = exists().where(col(DeviceRegistrationRow.user_id) == user_id)
        statement = (
            select(user_id, col(UserRow.preferred_language))
            .select_from(UserRow)
            .outerjoin(
                NotificationPreferenceRow,
                col(NotificationPreferenceRow.user_id) == user_id,
            )
            .where(
                col(UserRow.status) == "active",
                col(UserRow.deleted_at).is_(None),
                has_device,
                or_(
                    col(NotificationPreferenceRow.id).is_(None),
                    col(NotificationPreferenceRow.daily_image).is_(True),
                ),
            )
        )
        async with self._session_factory() as session:
            result = await session.execute(statement)
            return [
                Recipient(user_id=row_user_id, language=Language(language))
                for row_user_id, language in result
            ]


class SqlDailyImageLog:
    """``DailyImageLog`` in PostgreSQL; the primary key makes the claim atomic."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def was_sent(self, day: date) -> bool:
        statement = select(col(DailyImageNoticeRow.day)).where(
            col(DailyImageNoticeRow.day) == day
        )
        async with self._session_factory() as session:
            return (await session.execute(statement)).first() is not None

    async def claim(self, day: date) -> bool:
        statement = (
            insert(DailyImageNoticeRow)
            .values(day=day)
            .on_conflict_do_nothing()
            .returning(col(DailyImageNoticeRow.day))
        )
        async with self._session_factory() as session:
            claimed = (await session.execute(statement)).first()
            await session.commit()
        return claimed is not None
