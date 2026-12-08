"""iCalendar renderer of an event (TG-76, task #681)."""

from datetime import UTC, datetime, timedelta, timezone
from typing import cast

import pytest
from icalendar import Calendar, Event

from app.domain.events.models import (
    AstronomicalEvent,
    EventCategory,
    Location,
)
from app.infrastructure.events.calendar import IcalEventCalendarRenderer
from tests.factories.events import make_event

START = datetime(2026, 8, 12, 21, 30, tzinfo=UTC)
END = START + timedelta(hours=3)
URL = "https://ll.thespacedevs.com/2.3.0/launches/launch-1/"
NOW = datetime(2026, 12, 5, 16, 45, 10, tzinfo=UTC)


def _render(event: AstronomicalEvent, now: datetime = NOW) -> str:
    return IcalEventCalendarRenderer(now=lambda: now).render(event)


def _unfolded(text: str) -> list[str]:
    """Logical content lines of an iCalendar text (RFC 5545 unfolding)."""
    return text.replace("\r\n ", "").split("\r\n")


def _vevent(text: str) -> Event:
    events = Calendar.from_ical(text).walk("VEVENT")
    assert len(events) == 1
    return cast(Event, events[0])


def _event(**changes: object) -> AstronomicalEvent:
    return make_event(START, END).model_copy(update=changes)


def test_tg76_calendar_has_version_prodid_and_one_vevent() -> None:
    text = _render(_event())

    lines = _unfolded(text)
    assert lines[0] == "BEGIN:VCALENDAR"
    assert "VERSION:2.0" in lines
    assert "PRODID:-//Perseida//Events//EN" in lines
    assert lines.count("BEGIN:VEVENT") == 1
    assert lines.count("END:VEVENT") == 1
    assert lines[-2:] == ["END:VCALENDAR", ""]
    assert len(Calendar.from_ical(text).walk("VEVENT")) == 1


def test_tg76_line_breaks_are_crlf() -> None:
    text = _render(_event())

    assert text.endswith("\r\n")
    assert "\n" not in text.replace("\r\n", "")


def test_tg76_uid_is_event_id_at_perseida() -> None:
    event = _event()

    assert str(_vevent(_render(event))["UID"]) == f"{event.id}@perseida"


def test_tg76_dtstamp_is_the_clock_not_the_event_start() -> None:
    # Without METHOD, DTSTAMP is the last revision (RFC 5545 §3.8.7.2): if it
    # were the start, a calendar could ignore an update that keeps the start.
    text = _render(_event())

    assert "DTSTAMP:20261205T164510Z" in _unfolded(text)


def test_tg76_dtstamp_from_a_non_utc_clock_is_converted_to_utc() -> None:
    plus_two = timezone(timedelta(hours=2))
    text = _render(_event(), now=datetime(2026, 12, 5, 18, 45, 10, tzinfo=plus_two))

    assert "DTSTAMP:20261205T164510Z" in _unfolded(text)


def test_tg76_dtstart_and_dtend_are_utc() -> None:
    text = _render(_event())
    vevent = _vevent(text)

    lines = _unfolded(text)
    assert "DTSTART:20260812T213000Z" in lines
    assert "DTEND:20260813T003000Z" in lines
    assert vevent.start == START
    assert vevent.end == END


def test_tg76_non_utc_times_are_converted_to_utc() -> None:
    local = START.astimezone(timezone(timedelta(hours=2)))

    text = _render(_event(starts_at=local, ends_at=local + timedelta(hours=3)))

    lines = _unfolded(text)
    assert "DTSTART:20260812T213000Z" in lines
    assert "DTEND:20260813T003000Z" in lines


def test_tg76_instantaneous_event_lasts_one_hour() -> None:
    text = _render(_event(ends_at=START))

    lines = _unfolded(text)
    assert "DTSTART:20260812T213000Z" in lines
    assert "DTEND:20260812T223000Z" in lines


def test_tg76_summary_description_and_category() -> None:
    event = _event(
        title="Perseids peak",
        summary="Up to 100 meteors per hour.",
        category=EventCategory.METEOR_SHOWER,
    )

    vevent = _vevent(_render(event))

    assert str(vevent["SUMMARY"]) == "Perseids peak"
    assert str(vevent["DESCRIPTION"]) == "Up to 100 meteors per hour."
    assert "CATEGORIES:meteor_shower" in _unfolded(_render(event))


def test_tg76_https_source_url_goes_to_url_and_after_the_summary() -> None:
    event = _event(summary="A batch of satellites.", source_url=URL)

    vevent = _vevent(_render(event))

    assert str(vevent["URL"]) == URL
    assert str(vevent["DESCRIPTION"]) == f"A batch of satellites.\n{URL}"


def test_tg76_non_https_source_url_is_in_neither_url_nor_description() -> None:
    event = _event(summary="A batch of satellites.", source_url="javascript:alert(1)")

    vevent = _vevent(_render(event))

    assert "URL" not in vevent
    assert str(vevent["DESCRIPTION"]) == "A batch of satellites."


@pytest.mark.parametrize(
    "unsafe_url",
    [
        "https://user:secret@ll.thespacedevs.com/launch-1/",
        "https://ll.thespacedevs.com/launch 1/",
        "https://ll.thespacedevs.com/launch-1/\x07",
        "https://",
    ],
    ids=["credentials", "blank", "control-character", "no-host"],
)
def test_tg76_https_link_that_is_not_safe_is_in_neither_url_nor_description(
    unsafe_url: str,
) -> None:
    """Starting with https:// is not enough: it must pass safe_https_url (ADR-0024)."""
    event = _event(summary="A batch of satellites.", source_url=unsafe_url)

    vevent = _vevent(_render(event))

    assert "URL" not in vevent
    assert str(vevent["DESCRIPTION"]) == "A batch of satellites."


def test_tg76_without_source_url_there_is_no_url_property() -> None:
    text = _render(_event(source_url=None))

    assert "URL" not in _vevent(text)
    assert not any(line.startswith("URL") for line in _unfolded(text))


def test_tg76_geo_is_latitude_and_longitude_when_there_is_a_location() -> None:
    event = _event(location=Location(latitude=28.5618, longitude=-80.577))

    text = _render(event)

    assert "GEO:28.5618;-80.577" in _unfolded(text)


def test_tg76_without_location_there_is_no_geo() -> None:
    text = _render(_event(location=None))

    assert "GEO" not in _vevent(text)
    assert not any(line.startswith("GEO") for line in _unfolded(text))


def test_tg76_absent_fields_leave_no_empty_lines() -> None:
    text = _render(_event(location=None, source_url=None))

    lines = _unfolded(text)[:-1]
    assert all(line for line in lines)
    assert all(not line.endswith(":") for line in lines)


def test_tg76_special_characters_are_escaped_in_the_raw_text() -> None:
    text = _render(_event(title="a, b; c \\ d\ne"))

    assert r"SUMMARY:a\, b\; c \\ d\ne" in _unfolded(text)


def test_tg76_injected_properties_cannot_break_the_file() -> None:
    title = (
        "Evil\r\nEND:VEVENT\r\nBEGIN:VALARM\r\nACTION:EMAIL\r\n"
        "END:VALARM\r\nBEGIN:VEVENT, x; y \\ z"
    )
    summary = "Sum\r\nATTENDEE:mailto:a@b.c\r\nEND:VEVENT\r\nBEGIN:VALARM\rX:1"

    text = _render(_event(title=title, summary=summary))

    calendar = Calendar.from_ical(text)
    assert len(calendar.walk("VEVENT")) == 1
    assert calendar.walk("VALARM") == []
    vevent = calendar.walk("VEVENT")[0]
    assert "ATTENDEE" not in vevent
    assert str(vevent["SUMMARY"]).replace("\n", "\r\n") == title
    assert "BEGIN:VALARM" not in _unfolded(text)
    assert "END:VEVENT\r\nBEGIN:VALARM" not in text


def test_tg76_no_physical_line_exceeds_75_octets() -> None:
    text = _render(
        _event(
            title="Eclipsi total de Sol à Perseides — " + "x" * 120 + " 🌠" * 30,
            summary="Descripció llarga àèíòú — " * 20 + "🌌" * 40,
            source_url=URL + "a" * 150,
        )
    )

    for line in text.split("\r\n"):
        assert len(line.encode()) <= 75


def test_tg76_folding_never_splits_a_utf8_character() -> None:
    title = "àé—🌠" * 60
    text = _render(_event(title=title))

    text.encode()  # lone surrogates would fail here
    assert str(_vevent(text)["SUMMARY"]) == title
    for line in text.split("\r\n"):
        assert line.encode().decode("utf-8") == line


def test_tg76_two_renders_of_the_same_event_at_the_same_instant_are_identical() -> None:
    event = _event(source_url=URL, location=Location(latitude=1.5, longitude=2.5))

    first = _render(event)
    second = _render(event)

    assert first == second
