import uuid

from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.ports import EventCalendarRenderer, EventRepository
from app.domain.shared.errors import NotFoundError


class EventCalendarService:
    """Exports a stored event as an iCalendar document (TG-76)."""

    def __init__(
        self, repository: EventRepository, renderer: EventCalendarRenderer
    ) -> None:
        self._repository = repository
        self._renderer = renderer

    async def export(self, event_id: uuid.UUID) -> str:
        """Return the iCalendar document of the event ``event_id``.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND`` if the event is not stored.
        """
        event = await self._repository.get(event_id)
        if event is None:
            raise NotFoundError(EVENT_NOT_FOUND, "Event does not exist")
        return self._renderer.render(event)
