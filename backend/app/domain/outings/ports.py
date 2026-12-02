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
    """Stored observation outings (TG-629). ``now`` must be timezone-aware."""

    async def get(self, outing_id: uuid.UUID) -> OutingDetails | None:
        """Return the outing and its author, or None if it does not exist."""
        ...

    async def add(self, outing: Outing) -> None:
        """Store a new outing."""
        ...

    async def add_with_author_participant(self, outing: Outing) -> None:
        """Store a new outing and its author as the first participant, in one
        transaction: either both are stored or neither is."""
        ...

    async def save(self, outing: Outing) -> None:
        """Store the new values of an existing outing."""
        ...

    async def delete(self, outing_id: uuid.UUID) -> None:
        """Remove the outing; nothing happens if it does not exist."""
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
