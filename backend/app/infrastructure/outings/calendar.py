from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from icalendar import Calendar, Event, vGeo

from app.domain.outings.models import Outing

PRODID = "-//Perseida//Outings//EN"
# RFC 5545 §3.6.1: DTEND must be later than DTSTART. The same rule as the events.
INSTANT_OUTING_DURATION = timedelta(hours=1)


def _utc_now() -> datetime:
    return datetime.now(UTC)


class IcalOutingCalendarRenderer:
    """Renders an outing as an RFC 5545 document with the ``icalendar`` library.

    Title, dates and place only: no description. Escaping and line folding are
    left to the library. ``DTSTAMP`` is the clock, as in the calendar of an event.
    """

    def __init__(self, now: Callable[[], datetime] = _utc_now) -> None:
        self._now = now

    def render(self, outing: Outing) -> str:
        """Return ``outing`` as an iCalendar document with one VEVENT."""
        start = outing.starts_at.astimezone(UTC)
        end = outing.ends_at.astimezone(UTC)
        if end == start:
            end = start + INSTANT_OUTING_DURATION

        vevent = Event()
        vevent.add("UID", f"{outing.id}@perseida")
        vevent.add("DTSTAMP", self._now().astimezone(UTC))
        vevent.add("DTSTART", start)
        vevent.add("DTEND", end)
        vevent.add("SUMMARY", outing.title)
        if outing.place is not None:
            parts = (outing.place.name, outing.place.address)
            vevent.add("LOCATION", ", ".join(part for part in parts if part))
        vevent.add("GEO", vGeo((outing.location.latitude, outing.location.longitude)))

        calendar = Calendar()
        calendar.add("VERSION", "2.0")
        calendar.add("PRODID", PRODID)
        calendar.add_component(vevent)
        return bytes(calendar.to_ical()).decode("utf-8")
