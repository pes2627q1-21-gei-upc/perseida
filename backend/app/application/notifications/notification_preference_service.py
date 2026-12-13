import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.notifications.ports import NotificationPreferenceRepository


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
        new_followers: bool | None = None,
        photo_votes: bool | None = None,
        daily_image: bool | None = None,
        direct_messages: bool | None = None,
    ) -> NotificationPreference:
        """Store the preference of ``user_id``, replacing the previous one."""
        existing = await self._repository.get(user_id)
        now = self._now()
        if existing is None:
            # Saved for the first time: a switch that is not given stays on.
            preference = NotificationPreference.create(
                user_id=user_id,
                categories=categories,
                lead_times=lead_times,
                now=now,
                new_followers=new_followers is not False,
                photo_votes=photo_votes is not False,
                daily_image=daily_image is not False,
                direct_messages=direct_messages is not False,
            )
        else:
            preference = existing.replace(
                categories=categories,
                lead_times=lead_times,
                now=now,
                new_followers=new_followers,
                photo_votes=photo_votes,
                daily_image=daily_image,
                direct_messages=direct_messages,
            )
        await self._repository.save(preference)
        return preference
