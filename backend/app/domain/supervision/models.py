"""Supervision of the published events and usage metrics (TG-79).

Read-only views over the data of other features. The categories are kept here
(not imported from the events feature): a test checks they match EventCategory.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal, get_args

from pydantic import AwareDatetime, BaseModel, ConfigDict

from app.domain.shared.errors import ValidationError
from app.domain.supervision.errors import SUPERVISION_INVALID_RANGE

SupervisedCategory = Literal["lunar", "solar", "meteor_shower", "launch"]
SUPERVISED_CATEGORIES: tuple[str, ...] = get_args(SupervisedCategory)

# Page size of the list of events.
PAGE_DEFAULT_LIMIT = 20
PAGE_MAX_LIMIT = 100


@dataclass(frozen=True)
class UsageWindows:
    """Start of the periods of the metrics, in whole UTC days (today included).

    «Last 7 days» is today and the 6 days before it, from 00:00 UTC; «last 30
    days», today and the 29 before. The same rule for every figure.
    """

    today: date
    since_7_days: datetime
    since_30_days: datetime

    @classmethod
    def at(cls, now: datetime) -> UsageWindows:
        today = now.astimezone(UTC).date()
        return cls(
            today=today,
            since_7_days=_start_of(today - timedelta(days=6)),
            since_30_days=_start_of(today - timedelta(days=29)),
        )

    @property
    def start_of_today(self) -> datetime:
        return _start_of(self.today)

    @property
    def first_day_of_7(self) -> date:
        return self.since_7_days.date()


def _start_of(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=UTC)


class WindowCounts(BaseModel):
    """How many things happened in the last 7 and the last 30 days (UTC days)."""

    model_config = ConfigDict(frozen=True)

    last_7_days: int
    last_30_days: int


class UsageMetrics(BaseModel):
    """Aggregated usage figures at ``generated_at``: no personal data (criteri 4).

    The users are the active accounts that are not deleted. The activity
    (subscriptions, posts, outings and chat messages, rooms and direct) counts
    everything that happened, whatever the account of its author is now.
    """

    model_config = ConfigDict(frozen=True)

    generated_at: AwareDatetime
    total_users: int
    active_today: int
    active_last_7_days: int
    new_users: WindowCounts
    subscriptions: WindowCounts
    posts: WindowCounts
    outings: WindowCounts
    chat_messages: WindowCounts


class SupervisedEvent(BaseModel):
    """A published event with the activity around it (criteri 2)."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    title: str
    category: str
    source: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    subscriptions: int
    posts: int
    outings: int


@dataclass(frozen=True)
class EventFilter:
    """Filter of the list of events: a category and a range of start days (UTC).

    Raises:
        ValidationError: SUPERVISION_INVALID_RANGE if ``starts_to`` is before
            ``starts_from``.
    """

    category: SupervisedCategory | None = None
    starts_from: date | None = None
    starts_to: date | None = None

    def __post_init__(self) -> None:
        if (
            self.starts_from is not None
            and self.starts_to is not None
            and self.starts_to < self.starts_from
        ):
            raise ValidationError(SUPERVISION_INVALID_RANGE)

    def starts_at_or_after(self) -> datetime | None:
        """First instant of ``starts_from`` (UTC), inclusive."""
        if self.starts_from is None:
            return None
        return datetime.combine(self.starts_from, time.min, tzinfo=UTC)

    def starts_before(self) -> datetime | None:
        """First instant after ``starts_to`` (UTC): the whole last day counts."""
        if self.starts_to is None:
            return None
        return datetime.combine(
            self.starts_to + timedelta(days=1), time.min, tzinfo=UTC
        )


@dataclass(frozen=True)
class EventPosition:
    """Keyset position in the list: events go from the latest start to the earliest."""

    starts_at: datetime
    id: uuid.UUID
