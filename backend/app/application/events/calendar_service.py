import logging
import uuid

from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.ports import EventCalendarRenderer, EventRepository
from app.domain.shared.errors import NotFoundError
from app.domain.shared.ports import ActivityTracker

logger = logging.getLogger(__name__)

# The activity the achievements hear of (TG-862); counted once per event.
EVENT_EXPORTED = "event_exported"


class EventCalendarService:
    """Exports a stored event as an iCalendar document (TG-76)."""

    def __init__(
        self,
        repository: EventRepository,
        renderer: EventCalendarRenderer,
        *,
        tracker: ActivityTracker | None = None,
    ) -> None:
        self._repository = repository
        self._renderer = renderer
        self._tracker = tracker

    async def export(self, event_id: uuid.UUID) -> str:
        """Return the iCalendar document of the event ``event_id``.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND`` if the event is not stored.
        """
        event = await self._repository.get(event_id)
        if event is None:
            raise NotFoundError(EVENT_NOT_FOUND, "Event does not exist")
        return self._renderer.render(event)

    async def record_export(self, event_id: uuid.UUID, user_id: uuid.UUID) -> None:
        """``user_id`` exported the event: it counts for their achievements, once
        per event (TG-862). The export itself stays public and needs no session.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND`` if the event is not stored.
        """
        if await self._repository.get(event_id) is None:
            raise NotFoundError(EVENT_NOT_FOUND, "Event does not exist")
        if self._tracker is None:
            return
        try:
            await self._tracker.done(user_id, EVENT_EXPORTED, event_id)
        except Exception:
            # Already exported: the achievements must not fail the request.
            logger.warning("Could not report an export", exc_info=True)
