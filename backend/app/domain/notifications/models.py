from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator

from app.domain.notifications.errors import (
    NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED,
    NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED,
    NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED,
    NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE,
    NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.location import Location

# TG-74: radius in kilometres (half the Earth's circumference is about 20000).
RADIUS_MIN_KM = 1
RADIUS_MAX_KM = 20000


class NotificationCategory(StrEnum):
    """Kinds of event a user can be notified about. Same values as
    ``EventCategory``; an architecture test keeps them in sync, so this feature does
    not import the events one."""

    LUNAR = "lunar"
    SOLAR = "solar"
    METEOR_SHOWER = "meteor_shower"
    LAUNCH = "launch"


class LeadTime(StrEnum):
    """How long before an event the notification is sent."""

    ONE_HOUR = "1h"
    ONE_DAY = "1d"
    SEVEN_DAYS = "7d"


class NotificationPreference(BaseModel):
    """What a user wants to be notified about (TG-74): one per user.

    Without ``location`` and ``radius_km`` the user is notified of events anywhere.
    No categories means notifications are off.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    user_id: uuid.UUID
    categories: tuple[NotificationCategory, ...]
    lead_times: tuple[LeadTime, ...]
    location: Location | None = None
    radius_km: int | None = None
    created_at: AwareDatetime
    updated_at: AwareDatetime

    @model_validator(mode="after")
    def _check_invariants(self) -> Self:
        if len(set(self.categories)) != len(self.categories):
            raise ValidationError(
                NOTIFICATION_PREFERENCE_CATEGORIES_DUPLICATED,
                "Notification categories must not be repeated",
            )
        if len(set(self.lead_times)) != len(self.lead_times):
            raise ValidationError(
                NOTIFICATION_PREFERENCE_LEAD_TIMES_DUPLICATED,
                "Notification lead times must not be repeated",
            )
        if self.categories and not self.lead_times:
            raise ValidationError(
                NOTIFICATION_PREFERENCE_LEAD_TIMES_REQUIRED,
                "At least one lead time is required when there are categories",
            )
        if (self.location is None) != (self.radius_km is None):
            raise ValidationError(
                NOTIFICATION_PREFERENCE_LOCATION_INCOMPLETE,
                "Location and radius must be set together",
            )
        if self.radius_km is not None and not (
            RADIUS_MIN_KM <= self.radius_km <= RADIUS_MAX_KM
        ):
            raise ValidationError(
                NOTIFICATION_PREFERENCE_RADIUS_OUT_OF_RANGE,
                f"Radius must be between {RADIUS_MIN_KM} and {RADIUS_MAX_KM} km",
            )
        return self

    @classmethod
    def default(cls, user_id: uuid.UUID, *, now: datetime) -> NotificationPreference:
        """The preference of a user who never configured it: every category, one
        day before, anywhere."""
        return cls.create(
            user_id=user_id,
            categories=list(NotificationCategory),
            lead_times=[LeadTime.ONE_DAY],
            location=None,
            radius_km=None,
            now=now,
        )

    @classmethod
    def create(
        cls,
        *,
        user_id: uuid.UUID,
        categories: list[NotificationCategory],
        lead_times: list[LeadTime],
        location: Location | None,
        radius_km: int | None,
        now: datetime,
    ) -> NotificationPreference:
        """Build the first preference of ``user_id``."""
        return cls(
            id=uuid.uuid7(),
            user_id=user_id,
            categories=tuple(categories),
            lead_times=tuple(lead_times),
            location=location,
            radius_km=radius_km,
            created_at=now,
            updated_at=now,
        )

    def replace(
        self,
        *,
        categories: list[NotificationCategory],
        lead_times: list[LeadTime],
        location: Location | None,
        radius_km: int | None,
        now: datetime,
    ) -> NotificationPreference:
        """Return a copy with the new values (PUT semantics: all of them replace the
        old ones). Keeps ``id``, ``user_id`` and ``created_at``."""
        return NotificationPreference(
            id=self.id,
            user_id=self.user_id,
            categories=tuple(categories),
            lead_times=tuple(lead_times),
            location=location,
            radius_km=radius_km,
            created_at=self.created_at,
            updated_at=now,
        )
