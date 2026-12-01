import uuid
from typing import Protocol

from app.domain.notifications.models import NotificationCategory, NotificationPreference
from app.domain.shared.location import Location


class NotificationPreferenceRepository(Protocol):
    """Stored notification preferences (TG-74), one per user."""

    async def get(self, user_id: uuid.UUID) -> NotificationPreference | None:
        """Return the preference of ``user_id``, or None if never saved."""
        ...

    async def save(self, preference: NotificationPreference) -> None:
        """Upsert: store the preference, replacing the one of the same user."""
        ...

    async def list_matching(
        self, category: NotificationCategory, location: Location | None
    ) -> list[NotificationPreference]:
        """Return the preferences that want an event of ``category`` at ``location``
        (contract for TG-75).

        A preference matches when it includes ``category`` and:

        - the event has a location and the preference has one: the event is within
          ``radius_km`` of it;
        - the event has no location (``location=None``): every preference matches;
        - the preference has no location: it matches any event.

        The lead time is not filtered here: the caller decides when to notify.
        """
        ...
