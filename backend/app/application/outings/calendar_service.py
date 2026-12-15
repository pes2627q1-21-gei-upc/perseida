import uuid

from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.ports import OutingCalendarRenderer, OutingRepository
from app.domain.shared.errors import NotFoundError


class OutingCalendarService:
    """Exports a stored outing as an iCalendar document (TG-868)."""

    def __init__(
        self, repository: OutingRepository, renderer: OutingCalendarRenderer
    ) -> None:
        self._repository = repository
        self._renderer = renderer

    async def export(self, outing_id: uuid.UUID) -> str:
        """Return the iCalendar document of the outing ``outing_id``.

        Raises:
            NotFoundError: ``OUTING_NOT_FOUND`` if there is no such outing.
        """
        details = await self._repository.get(outing_id)
        if details is None:
            raise NotFoundError(OUTING_NOT_FOUND, "Outing not found")
        return self._renderer.render(details.outing)
