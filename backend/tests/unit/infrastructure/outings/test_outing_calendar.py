"""iCalendar renderer of an outing (TG-868)."""

import uuid
from datetime import UTC, datetime, timedelta, timezone
from typing import cast

from icalendar import Calendar, Event

from app.domain.outings.models import Outing, OutingPlace
from app.domain.shared.location import Location
from app.infrastructure.outings.calendar import IcalOutingCalendarRenderer

NOW = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)
CEST = timezone(timedelta(hours=2))
START = datetime(2027, 8, 12, 23, 0, tzinfo=CEST)


def _outing(
    place: OutingPlace | None = None, duration: timedelta = timedelta(hours=2)
) -> Outing:
    return Outing.create(
        author_id=uuid.uuid4(),
        title="Perseides; a la serra, avui",
        description="Portem mantes",
        starts_at=START,
        ends_at=START + duration,
        location=Location(latitude=42.05, longitude=0.73),
        event_id=None,
        place=place,
        now=NOW,
    )


def _vevent(outing: Outing) -> Event:
    text = IcalOutingCalendarRenderer(now=lambda: NOW).render(outing)
    events = Calendar.from_ical(text).walk("VEVENT")
    assert len(events) == 1
    return cast(Event, events[0])


def test_tg868_has_the_title_the_dates_in_utc_and_the_coordinates() -> None:
    outing = _outing()

    vevent = _vevent(outing)

    assert str(vevent["UID"]) == f"{outing.id}@perseida"
    assert str(vevent["SUMMARY"]) == "Perseides; a la serra, avui"
    assert vevent.decoded("DTSTART") == datetime(2027, 8, 12, 21, 0, tzinfo=UTC)
    assert vevent.decoded("DTEND") == datetime(2027, 8, 12, 23, 0, tzinfo=UTC)
    assert vevent.decoded("DTSTAMP") == NOW
    assert vevent["GEO"].to_ical() == "42.05;0.73"


def test_tg868_an_outing_that_ends_when_it_starts_gets_a_one_hour_block() -> None:
    # RFC 5545 §3.6.1: DTEND must be later than DTSTART. The same rule as the events.
    vevent = _vevent(_outing(duration=timedelta(0)))

    assert vevent.decoded("DTSTART") == datetime(2027, 8, 12, 21, 0, tzinfo=UTC)
    assert vevent.decoded("DTEND") == datetime(2027, 8, 12, 22, 0, tzinfo=UTC)


def test_tg868_a_short_outing_keeps_its_own_end() -> None:
    vevent = _vevent(_outing(duration=timedelta(minutes=1)))

    assert vevent.decoded("DTEND") == datetime(2027, 8, 12, 21, 1, tzinfo=UTC)


def test_tg868_leaves_the_description_out() -> None:
    assert "DESCRIPTION" not in _vevent(_outing())


def test_tg868_says_the_place_with_its_name_and_address() -> None:
    vevent = _vevent(
        _outing(OutingPlace(name="Biblioteca", address="Carrer del Carme, 47"))
    )

    assert str(vevent["LOCATION"]) == "Biblioteca, Carrer del Carme, 47"


def test_tg868_says_only_the_name_when_the_place_has_no_address() -> None:
    vevent = _vevent(_outing(OutingPlace(name="Biblioteca", address="")))

    assert str(vevent["LOCATION"]) == "Biblioteca"


def test_tg868_has_no_location_text_without_a_place() -> None:
    assert "LOCATION" not in _vevent(_outing())
