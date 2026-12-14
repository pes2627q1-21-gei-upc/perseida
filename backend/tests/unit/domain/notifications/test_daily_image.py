"""When the notice of the picture of the day is sent and what it says (TG-878)."""

from datetime import UTC, date, datetime

import pytest

from app.domain.notifications.daily_image import daily_image_day
from app.domain.notifications.notices import build_daily_image
from app.domain.shared.language import Language

DAY = date(2026, 12, 14)


@pytest.mark.parametrize(
    ("now", "day"),
    [
        # Winter: Spain is UTC+1, so 10:00 is 09:00 UTC and 22:00 is 21:00 UTC.
        (datetime(2026, 12, 14, 8, 59, tzinfo=UTC), None),
        (datetime(2026, 12, 14, 9, 0, tzinfo=UTC), DAY),
        (datetime(2026, 12, 14, 20, 59, tzinfo=UTC), DAY),
        (datetime(2026, 12, 14, 21, 0, tzinfo=UTC), None),
        (datetime(2026, 12, 14, 0, 30, tzinfo=UTC), None),
        # Summer: UTC+2.
        (datetime(2027, 6, 1, 7, 59, tzinfo=UTC), None),
        (datetime(2027, 6, 1, 8, 0, tzinfo=UTC), date(2027, 6, 1)),
        (datetime(2027, 6, 1, 20, 0, tzinfo=UTC), None),
    ],
)
def test_tg878_the_notice_goes_between_10_and_22_in_spain(
    now: datetime, day: date | None
) -> None:
    assert daily_image_day(now) == day


@pytest.mark.parametrize(
    ("language", "title", "body"),
    [
        (
            Language.CA,
            "Imatge del dia",
            "Ja tens la nova imatge astronòmica del dia.",
        ),
        (
            Language.ES,
            "Imagen del día",
            "Ya tienes la nueva imagen astronómica del día.",
        ),
        (
            Language.EN,
            "Picture of the day",
            "The new astronomy picture of the day is here.",
        ),
    ],
)
def test_tg878_the_notice_is_in_the_language_of_who_receives_it(
    language: Language, title: str, body: str
) -> None:
    notice = build_daily_image(DAY, language)

    assert (notice.title, notice.body) == (title, body)
    assert notice.data == {"type": "daily_image", "date": "2026-12-14"}
