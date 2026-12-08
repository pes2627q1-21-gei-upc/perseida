from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from icalendar import Calendar, Event, vGeo

from app.domain.events.models import AstronomicalEvent
from app.domain.shared.text import safe_https_url

PRODID = "-//Perseida//Events//EN"
INSTANT_EVENT_DURATION = timedelta(hours=1)


def _utc_now() -> datetime:
    return datetime.now(UTC)


class IcalEventCalendarRenderer:
    """Renders an event as an RFC 5545 document with the ``icalendar`` library.

    Escaping and line folding are left to the library. ``DTSTAMP`` is the
    clock: with no ``METHOD`` it is the last revision (RFC 5545 §3.8.7.2), so a
    calendar does not skip an update that keeps the start.
    """

    def __init__(self, now: Callable[[], datetime] = _utc_now) -> None:
        self._now = now

    def render(self, event: AstronomicalEvent) -> str:
        """Return ``event`` as an iCalendar document with one VEVENT."""
        start = event.starts_at.astimezone(UTC)
        end = event.ends_at.astimezone(UTC)
        if end == start:
            end = start + INSTANT_EVENT_DURATION

        description = event.summary
        vevent = Event()
        vevent.add("UID", f"{event.id}@perseida")
        vevent.add("DTSTAMP", self._now().astimezone(UTC))
        vevent.add("DTSTART", start)
        vevent.add("DTEND", end)
        vevent.add("SUMMARY", event.title)
        link = safe_https_url(event.source_url)
        if link is not None:
            description = f"{description}\n{link}"
            vevent.add("URL", link)
        vevent.add("DESCRIPTION", description)
        vevent.add("CATEGORIES", [event.category.value])
        if event.location is not None:
            vevent.add("GEO", vGeo((event.location.latitude, event.location.longitude)))

        calendar = Calendar()
        calendar.add("VERSION", "2.0")
        calendar.add("PRODID", PRODID)
        calendar.add_component(vevent)
        return bytes(calendar.to_ical()).decode("utf-8")
