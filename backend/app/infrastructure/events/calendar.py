from datetime import UTC, timedelta

from icalendar import Calendar, Event, vGeo

from app.domain.events.models import AstronomicalEvent

PRODID = "-//Perseida//Events//EN"
INSTANT_EVENT_DURATION = timedelta(hours=1)


class IcalEventCalendarRenderer:
    """Renders an event as an RFC 5545 document with the ``icalendar`` library.

    Escaping and line folding are left to the library. ``DTSTAMP`` is the event
    start, not the clock, so the same event always renders the same text.
    """

    def render(self, event: AstronomicalEvent) -> str:
        """Return ``event`` as an iCalendar document with one VEVENT."""
        start = event.starts_at.astimezone(UTC)
        end = event.ends_at.astimezone(UTC)
        if end == start:
            end = start + INSTANT_EVENT_DURATION

        description = event.summary
        vevent = Event()
        vevent.add("UID", f"{event.id}@perseida")
        vevent.add("DTSTAMP", start)
        vevent.add("DTSTART", start)
        vevent.add("DTEND", end)
        vevent.add("SUMMARY", event.title)
        if event.source_url is not None:
            description = f"{description}\n{event.source_url}"
            if event.source_url.startswith("https://"):
                vevent.add("URL", event.source_url)
        vevent.add("DESCRIPTION", description)
        vevent.add("CATEGORIES", [event.category.value])
        if event.location is not None:
            vevent.add("GEO", vGeo((event.location.latitude, event.location.longitude)))

        calendar = Calendar()
        calendar.add("VERSION", "2.0")
        calendar.add("PRODID", PRODID)
        calendar.add_component(vevent)
        return bytes(calendar.to_ical()).decode("utf-8")
