import uuid
from collections.abc import Iterable
from datetime import datetime
from typing import Protocol

from app.domain.outings.models import (
    Outing,
    OutingCursor,
    OutingDetails,
    OutingRepositoryPage,
)


class OutingRepository(Protocol):
    """Stored observation outings (TG-629). ``now`` must be timezone-aware.

    Last-write-wins (TG-66): ``save`` and ``delete`` are conditional writes. The
    condition ``stored updated_at <= write time`` is checked by the storage in the
    same statement that writes (``UPDATE/DELETE ... WHERE id = :id AND updated_at
    <= :t``), never by reading first and writing after: two writes that race must
    not both win (lesson of TG-80).
    """

    async def get(self, outing_id: uuid.UUID) -> OutingDetails | None:
        """Return the outing and its author, or None if it does not exist."""
        ...

    async def add(self, outing: Outing) -> None:
        """Store a new outing."""
        ...

    async def add_with_author_participant(self, outing: Outing) -> Outing:
        """Store a new outing and its author as the first participant, in one
        transaction: either both are stored or neither is. Return the stored
        outing.

        If ``outing.client_id`` is set and the author already stored an outing
        with it, nothing is stored and that outing is returned: the unique
        (author, client_id) guarantees it also when two creates race.
        """
        ...

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_id: uuid.UUID
    ) -> OutingDetails | None:
        """Return the outing ``author_id`` created with ``client_id``, and its
        author, if any."""
        ...

    async def save(self, outing: Outing) -> None:
        """Store the new values of an existing outing, only if the stored
        ``updated_at`` is not newer than ``outing.updated_at``.

        Raises:
            StaleWriteError: the stored outing is newer (``STALE_WRITE``); its
                ``current`` is the stored ``OutingDetails``.
            NotFoundError: the outing does not exist (``OUTING_NOT_FOUND``).
        """
        ...

    async def delete(self, outing_id: uuid.UUID, *, at: datetime | None = None) -> None:
        """Remove the outing, only if its stored ``updated_at`` is not newer than
        ``at``.

        Without ``at`` the delete is unconditional and nothing happens if the
        outing does not exist.

        Raises:
            StaleWriteError: with ``at``, the stored outing is newer
                (``STALE_WRITE``); its ``current`` is the stored ``OutingDetails``.
            NotFoundError: with ``at``, the outing does not exist
                (``OUTING_NOT_FOUND``).
        """
        ...

    async def list_upcoming(
        self,
        now: datetime,
        *,
        after: OutingCursor | None = None,
        limit: int,
        event_id: uuid.UUID | None = None,
        author_id: uuid.UUID | None = None,
    ) -> OutingRepositoryPage:
        """Return up to ``limit`` outings with ``starts_at >= now``, sorted by
        ``starts_at`` and then ``id``, only those after the ``after`` position and
        optionally only those of ``event_id`` or of ``author_id``. The page has the
        cursor of the next one, or None if there are no more."""
        ...


class EventLookup(Protocol):
    """Whether an astronomical event exists. An outing only points to an event by
    id, so it needs nothing else from the events feature."""

    async def exists(self, event_id: uuid.UUID) -> bool:
        """Return whether an event with ``event_id`` is stored."""
        ...


class OutingParticipants(Protocol):
    """Who takes part in which outing (TG-668). The author is one of them."""

    async def add(
        self, user_id: uuid.UUID, outing_id: uuid.UUID, joined_at: datetime
    ) -> bool:
        """Add the participant; return whether it is new. A second call for the
        same pair keeps the first ``joined_at`` and returns False."""
        ...

    async def remove(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> None:
        """Remove the participant; nothing happens if it was not one."""
        ...

    async def is_participant(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> bool:
        """Return whether ``user_id`` takes part in ``outing_id``."""
        ...

    async def participating(
        self, user_id: uuid.UUID, outing_ids: Iterable[uuid.UUID]
    ) -> set[uuid.UUID]:
        """Return, in one query, the ids of ``outing_ids`` that ``user_id`` takes
        part in."""
        ...


class OutingCalendarRenderer(Protocol):
    """Renders an outing as an iCalendar document (TG-868)."""

    def render(self, outing: Outing) -> str:
        """Return ``outing`` as an iCalendar (RFC 5545) document.

        Pure: no I/O.
        """
        ...
