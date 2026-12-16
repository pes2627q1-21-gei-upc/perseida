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
)
from app.domain.shared.errors import ValidationError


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

    No categories means the notices of events are off. The other kinds of notice
    have their own switch (TG-875), on by default.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    user_id: uuid.UUID
    categories: tuple[NotificationCategory, ...]
    lead_times: tuple[LeadTime, ...]
    new_followers: bool = True
    photo_votes: bool = True
    daily_image: bool = True
    direct_messages: bool = True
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
        return self

    @classmethod
    def default(cls, user_id: uuid.UUID, *, now: datetime) -> NotificationPreference:
        """The preference of a user who never configured it: every category, one
        day before, every switch on."""
        return cls.create(
            user_id=user_id,
            categories=list(NotificationCategory),
            lead_times=[LeadTime.ONE_DAY],
            now=now,
        )

    @classmethod
    def create(
        cls,
        *,
        user_id: uuid.UUID,
        categories: list[NotificationCategory],
        lead_times: list[LeadTime],
        now: datetime,
        new_followers: bool = True,
        photo_votes: bool = True,
        daily_image: bool = True,
        direct_messages: bool = True,
    ) -> NotificationPreference:
        """Build the first preference of ``user_id``."""
        return cls(
            id=uuid.uuid7(),
            user_id=user_id,
            categories=tuple(categories),
            lead_times=tuple(lead_times),
            new_followers=new_followers,
            photo_votes=photo_votes,
            daily_image=daily_image,
            direct_messages=direct_messages,
            created_at=now,
            updated_at=now,
        )

    def replace(
        self,
        *,
        categories: list[NotificationCategory],
        lead_times: list[LeadTime],
        now: datetime,
        new_followers: bool | None = None,
        photo_votes: bool | None = None,
        daily_image: bool | None = None,
        direct_messages: bool | None = None,
    ) -> NotificationPreference:
        """Return a copy with the new values (PUT semantics: all of them replace the
        old ones), but a switch that is None keeps its value. Keeps ``id``,
        ``user_id`` and ``created_at``."""
        return NotificationPreference(
            id=self.id,
            user_id=self.user_id,
            categories=tuple(categories),
            lead_times=tuple(lead_times),
            new_followers=self.new_followers
            if new_followers is None
            else new_followers,
            photo_votes=self.photo_votes if photo_votes is None else photo_votes,
            daily_image=self.daily_image if daily_image is None else daily_image,
            direct_messages=self.direct_messages
            if direct_messages is None
            else direct_messages,
            created_at=self.created_at,
            updated_at=now,
        )
