import uuid

from sqlalchemy import ColumnElement, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.infrastructure.notifications.tables import NotificationPreferenceRow

SWITCHES = ("new_followers", "photo_votes", "daily_image", "direct_messages")


def preference_to_entity(row: NotificationPreferenceRow) -> NotificationPreference:
    assert row.created_at is not None  # noqa: S101 - filled by PostgreSQL
    assert row.updated_at is not None  # noqa: S101
    return NotificationPreference(
        id=row.id,
        user_id=row.user_id,
        categories=tuple(NotificationCategory(c) for c in row.categories),
        lead_times=tuple(LeadTime(t) for t in row.lead_times),
        new_followers=row.new_followers,
        photo_votes=row.photo_votes,
        daily_image=row.daily_image,
        direct_messages=row.direct_messages,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def preference_matches(category: NotificationCategory) -> ColumnElement[bool]:
    """The preference includes ``category``. Shared with the reminders."""
    return col(NotificationPreferenceRow.categories).contains([category.value])


class SqlNotificationPreferenceRepository:
    """Notification preferences stored in PostgreSQL. Each call uses its own
    session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        async with self._session_factory() as session:
            row = (
                await session.execute(
                    select(NotificationPreferenceRow).where(
                        col(NotificationPreferenceRow.user_id) == user_id
                    )
                )
            ).scalar_one_or_none()
            return None if row is None else preference_to_entity(row)

    async def save(self, preference: NotificationPreference) -> None:
        values = {
            "id": preference.id,
            "user_id": preference.user_id,
            "categories": [c.value for c in preference.categories],
            "lead_times": [t.value for t in preference.lead_times],
            **{name: getattr(preference, name) for name in SWITCHES},
            "created_at": preference.created_at,
            "updated_at": preference.updated_at,
        }
        statement = insert(NotificationPreferenceRow).values(**values)
        # The row keeps its id and created_at; everything else is replaced.
        statement = statement.on_conflict_do_update(
            index_elements=["user_id"],
            set_={
                key: statement.excluded[key]
                for key in (
                    "categories",
                    "lead_times",
                    *SWITCHES,
                    "updated_at",
                )
            },
        )
        async with self._session_factory() as session:
            await session.execute(statement)
            await session.commit()

    async def list_matching(
        self, category: NotificationCategory
    ) -> list[NotificationPreference]:
        condition = preference_matches(category)
        async with self._session_factory() as session:
            result = await session.execute(
                select(NotificationPreferenceRow).where(condition)
            )
            return [preference_to_entity(row) for row in result.scalars()]
