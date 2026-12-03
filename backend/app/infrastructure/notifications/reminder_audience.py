from sqlalchemy import exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.events.models import AstronomicalEvent
from app.domain.notifications.models import NotificationCategory
from app.domain.notifications.reminders import ReminderCandidate
from app.domain.shared.language import Language
from app.infrastructure.devices.tables import DeviceRegistrationRow
from app.infrastructure.events.tables import EventSubscriptionRow
from app.infrastructure.notifications.repository import (
    preference_matches,
    preference_to_entity,
)
from app.infrastructure.notifications.tables import NotificationPreferenceRow
from app.infrastructure.users.tables import UserRow


class SqlReminderAudience:
    """Who can get the reminder of an event, in one query. Each call uses its own
    session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def candidates_for(self, event: AstronomicalEvent) -> list[ReminderCandidate]:
        user_id = col(UserRow.id)
        subscribed = exists().where(
            col(EventSubscriptionRow.user_id) == user_id,
            col(EventSubscriptionRow.event_id) == event.id,
        )
        has_device = exists().where(col(DeviceRegistrationRow.user_id) == user_id)
        category = NotificationCategory(event.category.value)
        statement = (
            select(
                user_id,
                col(UserRow.preferred_language),
                NotificationPreferenceRow,
                subscribed.label("subscribed"),
            )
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
                    subscribed,
                    col(NotificationPreferenceRow.id).is_(None),
                    preference_matches(category, event.location),
                ),
            )
        )
        async with self._session_factory() as session:
            result = await session.execute(statement)
            return [
                ReminderCandidate(
                    user_id=row_user_id,
                    language=Language(language),
                    subscribed=is_subscribed,
                    preference=None
                    if preference is None
                    else preference_to_entity(preference),
                )
                for row_user_id, language, preference, is_subscribed in result
            ]
