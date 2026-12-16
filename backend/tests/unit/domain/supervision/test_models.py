"""EventFilter and the categories of the supervision (TG-79 criteri 2)."""

from datetime import UTC, date, datetime, timedelta, timezone

import pytest

from app.domain.events.models import EventCategory
from app.domain.shared.errors import ValidationError
from app.domain.supervision.errors import SUPERVISION_INVALID_RANGE
from app.domain.supervision.models import (
    SUPERVISED_CATEGORIES,
    EventFilter,
    UsageWindows,
)


def test_the_categories_are_the_ones_of_the_events() -> None:
    # Kept apart so the supervision imports no other feature; they must not drift.
    assert set(SUPERVISED_CATEGORIES) == {c.value for c in EventCategory}


def test_an_empty_filter_has_no_bounds() -> None:
    event_filter = EventFilter()

    assert event_filter.starts_at_or_after() is None
    assert event_filter.starts_before() is None


def test_the_range_takes_the_whole_last_day_in_utc() -> None:
    event_filter = EventFilter(
        starts_from=date(2026, 12, 1), starts_to=date(2026, 12, 3)
    )

    assert event_filter.starts_at_or_after() == datetime(2026, 12, 1, tzinfo=UTC)
    assert event_filter.starts_before() == datetime(2026, 12, 4, tzinfo=UTC)


def test_a_single_day_is_a_valid_range() -> None:
    day = date(2026, 12, 1)

    event_filter = EventFilter(starts_from=day, starts_to=day)

    assert event_filter.starts_before() == datetime(2026, 12, 2, tzinfo=UTC)


def test_an_open_range_keeps_only_its_bound() -> None:
    assert EventFilter(starts_to=date(2026, 12, 3)).starts_at_or_after() is None
    assert EventFilter(starts_from=date(2026, 12, 3)).starts_before() is None


def test_a_range_that_ends_before_it_starts_is_rejected() -> None:
    with pytest.raises(ValidationError) as error:
        EventFilter(starts_from=date(2026, 12, 3), starts_to=date(2026, 12, 2))

    assert error.value.code == SUPERVISION_INVALID_RANGE


def test_the_periods_are_whole_utc_days_with_today_included() -> None:
    windows = UsageWindows.at(datetime(2026, 12, 1, 12, 0, tzinfo=UTC))

    assert windows.today == date(2026, 12, 1)
    assert windows.start_of_today == datetime(2026, 12, 1, tzinfo=UTC)
    assert windows.since_7_days == datetime(2026, 11, 25, tzinfo=UTC)
    assert windows.first_day_of_7 == date(2026, 11, 25)
    assert windows.since_30_days == datetime(2026, 11, 2, tzinfo=UTC)


def test_a_time_in_another_zone_counts_by_its_utc_day() -> None:
    # 00:30 in Madrid on 2 December is still 1 December in UTC.
    madrid = timezone(timedelta(hours=1))

    windows = UsageWindows.at(datetime(2026, 12, 2, 0, 30, tzinfo=madrid))

    assert windows.today == date(2026, 12, 1)
    assert windows.since_7_days == datetime(2026, 11, 25, tzinfo=UTC)
