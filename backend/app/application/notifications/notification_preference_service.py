import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.notifications.ports import NotificationPreferenceRepository
from app.domain.shared.location import Location


def _utc_now() -> datetime:
    return datetime.now(UTC)


class NotificationPreferenceService:
    """What each user wants to be notified about (TG-74)."""

    def __init__(
        self,
        repository: NotificationPreferenceRepository,
        now: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._repository = repository
        self._now = now

    async def get(self, user_id: uuid.UUID) -> NotificationPreference:
        """The stored preference of ``user_id`` or the defaults (not saved)."""
        stored = await self._repository.get(user_id)
        if stored is not None:
            return stored
        return NotificationPreference.default(user_id, now=self._now())

    async def replace(
        self,
        user_id: uuid.UUID,
        *,
        categories: list[NotificationCategory],
        lead_times: list[LeadTime],
        location: Location | None,
        radius_km: int | None,
    ) -> NotificationPreference:
        """Store the preference of ``user_id``, replacing the previous one."""
        existing = await self._repository.get(user_id)
        now = self._now()
        if existing is None:
            preference = NotificationPreference.create(
                user_id=user_id,
                categories=categories,
                lead_times=lead_times,
                location=location,
                radius_km=radius_km,
                now=now,
            )
        else:
            preference = existing.replace(
                categories=categories,
                lead_times=lead_times,
                location=location,
                radius_km=radius_km,
                now=now,
            )
        await self._repository.save(preference)
        return preference
