import uuid

from app.domain.notifications.models import NotificationCategory, NotificationPreference


class FakeNotificationPreferenceRepository:
    """In-memory NotificationPreferenceRepository (TG-74), one preference per user.

    Records every ``save`` in ``saved``.
    """

    def __init__(self, *preferences: NotificationPreference) -> None:
        self.preferences: dict[uuid.UUID, NotificationPreference] = {
            p.user_id: p for p in preferences
        }
        self.saved: list[NotificationPreference] = []

    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        return self.preferences.get(user_id)

    async def save(self, preference: NotificationPreference) -> None:
        self.preferences[preference.user_id] = preference
        self.saved.append(preference)

    async def list_matching(
        self, category: NotificationCategory
    ) -> list[NotificationPreference]:
        return [p for p in self.preferences.values() if category in p.categories]
