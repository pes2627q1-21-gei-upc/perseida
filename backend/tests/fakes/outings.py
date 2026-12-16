from __future__ import annotations

import uuid
from collections.abc import Iterable
from datetime import datetime

from app.domain.outings import models
from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.models import Outing, OutingAuthor, OutingDetails
from app.domain.shared.errors import NotFoundError, StaleWriteError


class FakeOutingRepository:
    """In-memory OutingRepository. ``authors`` are the users the join would find;
    ``participants`` is where the author of a created outing is registered.

    Like the SQL one (TG-66): a ``client_id`` the author already used returns the
    stored outing; ``save`` and ``delete`` only apply if the stored ``updated_at``
    is not newer than the write time, and otherwise raise ``StaleWriteError`` with
    the stored outing and its author (``NotFoundError`` if it is gone)."""

    def __init__(
        self,
        authors: Iterable[OutingAuthor] = (),
        participants: FakeOutingParticipants | None = None,
    ) -> None:
        self.outings: dict[uuid.UUID, Outing] = {}
        self._authors = {author.id: author for author in authors}
        self._participants = participants

    def _details(self, outing: Outing) -> OutingDetails:
        return OutingDetails(outing=outing, author=self._authors[outing.author_id])

    async def get(self, outing_id: uuid.UUID) -> OutingDetails | None:
        outing = self.outings.get(outing_id)
        return None if outing is None else self._details(outing)

    async def add(self, outing: Outing) -> None:
        self.outings[outing.id] = outing

    async def add_with_author_participant(self, outing: Outing) -> Outing:
        if outing.client_id is not None:
            existing = await self.find_by_client_id(outing.author_id, outing.client_id)
            if existing is not None:
                return existing.outing
        self.outings[outing.id] = outing
        if self._participants is not None:
            await self._participants.add(outing.author_id, outing.id, outing.created_at)
        return outing

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_id: uuid.UUID
    ) -> OutingDetails | None:
        for outing in self.outings.values():
            if outing.author_id == author_id and outing.client_id == client_id:
                return self._details(outing)
        return None

    def _stored(self, outing_id: uuid.UUID) -> Outing:
        stored = self.outings.get(outing_id)
        if stored is None:
            raise NotFoundError(OUTING_NOT_FOUND, "Outing not found")
        return stored

    async def save(self, outing: Outing) -> None:
        stored = self._stored(outing.id)
        if outing.updated_at < stored.updated_at:
            raise StaleWriteError("STALE_WRITE", current=self._details(stored))
        self.outings[outing.id] = outing

    async def delete(self, outing_id: uuid.UUID, *, at: datetime | None = None) -> None:
        stored = self._stored(outing_id)
        if at is not None and at < stored.updated_at:
            raise StaleWriteError("STALE_WRITE", current=self._details(stored))
        del self.outings[outing_id]

    async def list_upcoming(
        self,
        now: datetime,
        *,
        after: models.OutingCursor | None = None,
        limit: int,
        event_id: uuid.UUID | None = None,
        author_id: uuid.UUID | None = None,
    ) -> models.OutingRepositoryPage:
        outings = [
            outing
            for outing in self.outings.values()
            if outing.starts_at >= now
            and (event_id is None or outing.event_id == event_id)
            and (author_id is None or outing.author_id == author_id)
            and (
                after is None
                or (outing.starts_at, outing.id) > (after.starts_at, after.id)
            )
        ]
        outings.sort(key=lambda outing: (outing.starts_at, outing.id))
        # Like the SQL repository: ask for limit + 1 rows to know if there are more.
        page = outings[:limit]
        next_cursor = (
            models.OutingCursor(starts_at=page[-1].starts_at, id=page[-1].id)
            if len(outings) > limit
            else None
        )
        return models.OutingRepositoryPage(
            outings=[self._details(outing) for outing in page],
            next_cursor=next_cursor,
        )


class FakeOutingParticipants:
    """In-memory OutingParticipants (TG-668): who joined which outing.

    A second ``add`` of the same ``(user_id, outing_id)`` keeps the first one.
    """

    def __init__(self) -> None:
        self.joined: dict[tuple[uuid.UUID, uuid.UUID], datetime] = {}

    async def add(
        self, user_id: uuid.UUID, outing_id: uuid.UUID, joined_at: datetime
    ) -> bool:
        key = (user_id, outing_id)
        if key in self.joined:
            return False
        self.joined[key] = joined_at
        return True

    async def remove(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> None:
        self.joined.pop((user_id, outing_id), None)

    async def is_participant(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> bool:
        return (user_id, outing_id) in self.joined

    async def participating(
        self, user_id: uuid.UUID, outing_ids: Iterable[uuid.UUID]
    ) -> set[uuid.UUID]:
        wanted = set(outing_ids)
        return {outing for owner, outing in self.joined if owner == user_id} & wanted
