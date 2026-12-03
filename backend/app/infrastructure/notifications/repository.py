import uuid

from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.shared.location import Location
from app.infrastructure.notifications.tables import NotificationPreferenceRow

METRES_PER_KM = 1000


def preference_to_entity(row: NotificationPreferenceRow) -> NotificationPreference:
    location = (
        None
        if row.latitude is None or row.longitude is None
        else Location(latitude=row.latitude, longitude=row.longitude)
    )
    assert row.created_at is not None  # noqa: S101 - filled by PostgreSQL
    assert row.updated_at is not None  # noqa: S101
    return NotificationPreference(
        id=row.id,
        user_id=row.user_id,
        categories=tuple(NotificationCategory(c) for c in row.categories),
        lead_times=tuple(LeadTime(t) for t in row.lead_times),
        location=location,
        radius_km=row.radius_km,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _event_point(location: Location) -> ColumnElement[object]:
    return func.geography(
        func.ST_SetSRID(func.ST_MakePoint(location.longitude, location.latitude), 4326)
    )


def _within_own_radius(location: Location) -> ColumnElement[bool]:
    """The preference has a location and the event is within its own radius."""
    preference_point = func.geography(
        func.ST_SetSRID(
            func.ST_MakePoint(
                col(NotificationPreferenceRow.longitude),
                col(NotificationPreferenceRow.latitude),
            ),
            4326,
        )
    )
    return func.ST_DWithin(
        preference_point,
        _event_point(location),
        col(NotificationPreferenceRow.radius_km) * METRES_PER_KM,
    )


def preference_matches(
    category: NotificationCategory, location: Location | None
) -> ColumnElement[bool]:
    """The preference includes ``category`` and, when the event has a ``location``,
    has none or the event is within its own radius. Shared with the reminders."""
    has_category = col(NotificationPreferenceRow.categories).contains([category.value])
    if location is None:
        return has_category
    return and_(
        has_category,
        or_(
            col(NotificationPreferenceRow.latitude).is_(None),
            _within_own_radius(location),
        ),
    )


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
            "latitude": preference.location.latitude if preference.location else None,
            "longitude": preference.location.longitude if preference.location else None,
            "radius_km": preference.radius_km,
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
                    "latitude",
                    "longitude",
                    "radius_km",
                    "updated_at",
                )
            },
        )
        async with self._session_factory() as session:
            await session.execute(statement)
            await session.commit()

    async def list_matching(
        self, category: NotificationCategory, location: Location | None
    ) -> list[NotificationPreference]:
        condition = preference_matches(category, location)
        async with self._session_factory() as session:
            result = await session.execute(
                select(NotificationPreferenceRow).where(condition)
            )
            return [preference_to_entity(row) for row in result.scalars()]
