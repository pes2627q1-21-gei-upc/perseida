"""EventCalendarService with fakes of its ports (TG-76, task 680)."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import pytest

from app.application.events.calendar_service import EventCalendarService
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.models import AstronomicalEvent, EventDraft, EventQuery
from app.domain.shared.errors import NotFoundError
from tests.factories.events import make_event

NOW = datetime(2026, 11, 17, 21, 0, tzinfo=UTC)
UNKNOWN_EVENT = uuid.UUID("01a1bd9a-ffff-7000-8000-000000000000")
RENDERED = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"

UPCOMING = make_event(NOW + timedelta(days=2), NOW + timedelta(days=2, hours=1))
ENDED = make_event(NOW - timedelta(days=3), NOW - timedelta(days=2))


class GetOnlyEventRepository:
    """Serves events by id; any other port method fails the test (criterion 4)."""

    def __init__(self, events: Sequence[AstronomicalEvent]) -> None:
        self._events = {event.id: event for event in events}
        self.get_calls: list[uuid.UUID] = []

    async def get(self, event_id: uuid.UUID) -> AstronomicalEvent | None:
        self.get_calls.append(event_id)
        return self._events.get(event_id)

    async def list_between(
        self, start: datetime, end: datetime
    ) -> list[AstronomicalEvent]:
        raise AssertionError("list_between must not be called")

    async def list_starting_between(
        self, start: datetime, end: datetime
    ) -> list[AstronomicalEvent]:
        raise AssertionError("list_starting_between must not be called")

    async def search(self, query: EventQuery) -> list[AstronomicalEvent]:
        raise AssertionError("search must not be called")

    async def upsert_many(self, drafts: Sequence[EventDraft]) -> None:
        raise AssertionError("upsert_many must not be called")

    async def exists(self, event_id: uuid.UUID) -> bool:
        raise AssertionError("exists must not be called")


class RecordingRenderer:
    """Returns a fixed text and records the events it is asked to render."""

    def __init__(self, text: str = RENDERED) -> None:
        self._text = text
        self.rendered: list[AstronomicalEvent] = []

    def render(self, event: AstronomicalEvent) -> str:
        self.rendered.append(event)
        return self._text


def _service(
    *events: AstronomicalEvent,
) -> tuple[EventCalendarService, GetOnlyEventRepository, RecordingRenderer]:
    repository = GetOnlyEventRepository(events)
    renderer = RecordingRenderer()
    return EventCalendarService(repository, renderer), repository, renderer


async def test_export_returns_the_rendered_text_of_the_stored_event() -> None:
    """TG-76: exporting an existing event returns what the renderer produces."""
    service, _, renderer = _service(UPCOMING)

    text = await service.export(UPCOMING.id)

    assert text == RENDERED
    assert renderer.rendered == [UPCOMING]
    assert renderer.rendered[0] is UPCOMING


async def test_export_of_an_unknown_event_raises_event_not_found() -> None:
    """TG-76: an event that is not stored is EVENT_NOT_FOUND, nothing rendered."""
    service, repository, renderer = _service(UPCOMING)

    with pytest.raises(NotFoundError) as raised:
        await service.export(UNKNOWN_EVENT)

    assert raised.value.code == EVENT_NOT_FOUND
    assert repository.get_calls == [UNKNOWN_EVENT]
    assert renderer.rendered == []


async def test_export_of_an_ended_event_still_renders_it() -> None:
    """TG-76: an event that already ended can be exported."""
    service, _, renderer = _service(ENDED)

    text = await service.export(ENDED.id)

    assert text == RENDERED
    assert renderer.rendered == [ENDED]


async def test_export_only_uses_repository_get() -> None:
    """TG-76: no refresh of sources, no listing: only ``repository.get``."""
    service, repository, _ = _service(UPCOMING, ENDED)

    await service.export(UPCOMING.id)
    await service.export(ENDED.id)

    assert repository.get_calls == [UPCOMING.id, ENDED.id]
