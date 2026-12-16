import json
import logging
import uuid
from collections.abc import Callable, Iterable
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict

from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.errors import ExternalServiceError, ForbiddenError
from app.domain.outings.errors import (
    OUTING_AUTHOR_CANNOT_LEAVE,
    OUTING_EVENT_NOT_FOUND,
    OUTING_FORBIDDEN,
    OUTING_NOT_FOUND,
)
from app.domain.outings.models import (
    Outing,
    OutingChanges,
    OutingCursor,
    OutingDetails,
    OutingPlace,
)
from app.domain.outings.ports import (
    EventLookup,
    OutingParticipants,
    OutingRepository,
)
from app.domain.realtime.models import chat_outing_room, room_revocation_channel
from app.domain.shared.errors import ConflictError, NotFoundError, ValidationError
from app.domain.shared.last_write_wins import effective_write_time
from app.domain.shared.location import Location
from app.domain.shared.ports import PubSub

logger = logging.getLogger(__name__)

INVALID_CURSOR = "INVALID_CURSOR"


class OutingPage(BaseModel):
    """A page of outings with the opaque cursor of the next one."""

    model_config = ConfigDict(frozen=True)

    outings: list[OutingDetails]
    next_cursor: str | None = None


def _utc_now() -> datetime:
    return datetime.now(UTC)


class OutingService:
    """Observation outings created by users (TG-629).

    Anyone with a session reads them; only the author edits or deletes one.
    Anyone may join an outing and leave it again (TG-668); the author is a
    participant from the start and cannot leave.
    """

    def __init__(
        self,
        repository: OutingRepository,
        events: EventLookup,
        now: Callable[[], datetime] = _utc_now,
        *,
        participants: OutingParticipants,
        pubsub: PubSub,
    ) -> None:
        self._repository = repository
        self._events = events
        self._now = now
        self._participants = participants
        self._pubsub = pubsub

    async def create(
        self,
        author_id: uuid.UUID,
        *,
        title: str,
        description: str,
        starts_at: datetime,
        ends_at: datetime,
        location: Location,
        event_id: uuid.UUID | None,
        place: OutingPlace | None = None,
        client_id: uuid.UUID | None = None,
    ) -> OutingDetails:
        """Create an outing of ``author_id``, optionally for ``event_id`` and at
        the recommended local ``place``.

        A resend with a ``client_id`` the author already used returns the outing
        created the first time (TG-66), without storing another one nor a second
        participant. It is looked up before validating: the resend of an outing
        that has already started still returns it.
        """
        if client_id is not None:
            existing = await self._repository.find_by_client_id(author_id, client_id)
            if existing is not None:
                return existing
        outing = Outing.create(
            author_id=author_id,
            title=title,
            description=description,
            starts_at=starts_at,
            ends_at=ends_at,
            location=location,
            event_id=event_id,
            place=place,
            now=self._now(),
            client_id=client_id,
        )
        await self._check_event(event_id)
        # One transaction: an outing never exists without its author taking part.
        # A create that raced with another of the same client_id gets that one.
        stored = await self._repository.add_with_author_participant(outing)
        return await self.get(stored.id)

    async def list_upcoming(
        self,
        *,
        event_id: uuid.UUID | None = None,
        author_id: uuid.UUID | None = None,
        cursor: str | None = None,
        limit: int = 20,
    ) -> OutingPage:
        """Return a page of the outings that have not started, sorted by start.

        Raises:
            ValidationError: ``cursor`` is malformed (``INVALID_CURSOR``).
        """
        after = None
        if cursor is not None:
            starts_at, outing_id = decode_cursor(cursor, INVALID_CURSOR)
            after = OutingCursor(starts_at=starts_at, id=outing_id)
        page = await self._repository.list_upcoming(
            self._now(),
            after=after,
            limit=limit,
            event_id=event_id,
            author_id=author_id,
        )
        return OutingPage(
            outings=page.outings,
            next_cursor=(
                encode_cursor(page.next_cursor.starts_at, page.next_cursor.id)
                if page.next_cursor is not None
                else None
            ),
        )

    async def get(self, outing_id: uuid.UUID) -> OutingDetails:
        """Return the outing with its author.

        Raises:
            NotFoundError: there is no such outing.
        """
        details = await self._repository.get(outing_id)
        if details is None:
            raise NotFoundError(OUTING_NOT_FOUND, "Outing not found")
        return details

    async def update(
        self,
        user_id: uuid.UUID,
        outing_id: uuid.UUID,
        changes: OutingChanges,
        *,
        client_updated_at: datetime | None = None,
    ) -> OutingDetails:
        """Apply ``changes`` to an outing of ``user_id``.

        Last-write-wins (TG-66): the edit is stamped with ``client_updated_at``
        (capped at now; now if not given) and is applied only if the stored
        outing is not newer. A start in the past is still judged with the real
        time.

        Raises:
            NotFoundError: there is no such outing.
            ForbiddenError: ``user_id`` is not its author.
            StaleWriteError: the stored outing is newer than the edit.
        """
        details = await self._own_outing(user_id, outing_id)
        now = self._now()
        updated = details.outing.update(
            changes, now=now, at=effective_write_time(client_updated_at, now)
        )
        if "event_id" in changes.model_fields_set:
            await self._check_event(changes.event_id)
        await self._repository.save(updated)
        # The author does not change: no need to read the outing again.
        return OutingDetails(outing=updated, author=details.author)

    async def delete(
        self,
        user_id: uuid.UUID,
        outing_id: uuid.UUID,
        *,
        client_updated_at: datetime | None = None,
    ) -> None:
        """Delete an outing of ``user_id``.

        Last-write-wins (TG-66): the delete is applied only if the stored outing
        is not newer than ``client_updated_at`` (capped at now; now if not given).

        Raises:
            NotFoundError: there is no such outing.
            ForbiddenError: ``user_id`` is not its author.
            StaleWriteError: the stored outing is newer than the delete.
        """
        await self._own_outing(user_id, outing_id)
        await self._repository.delete(
            outing_id, at=effective_write_time(client_updated_at, self._now())
        )

    async def join(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> bool:
        """Make ``user_id`` a participant of an outing; idempotent.

        Returns:
            Whether the user was not a participant yet.

        Raises:
            NotFoundError: there is no such outing.
        """
        await self.get(outing_id)
        return await self._participants.add(user_id, outing_id, self._now())

    async def leave(
        self, user_id: uuid.UUID, outing_id: uuid.UUID, *, google_sub: str
    ) -> None:
        """Stop ``user_id`` taking part in an outing; idempotent.

        ``google_sub`` is the subject of the user's session: the chat room of the
        outing is dropped from her open sockets (best effort).

        Raises:
            NotFoundError: there is no such outing.
            ConflictError: ``user_id`` is its author.
        """
        details = await self.get(outing_id)
        if details.outing.author_id == user_id:
            raise ConflictError(
                OUTING_AUTHOR_CANNOT_LEAVE, "The author cannot leave her outing"
            )
        await self._participants.remove(user_id, outing_id)
        try:
            await self._pubsub.publish(
                room_revocation_channel(google_sub),
                json.dumps({"room": chat_outing_room(outing_id)}),
            )
        except ExternalServiceError:
            logger.warning("Could not announce the lost chat room of an outing")

    async def participating(
        self, user_id: uuid.UUID, outing_ids: Iterable[uuid.UUID]
    ) -> set[uuid.UUID]:
        """Return which of ``outing_ids`` ``user_id`` takes part in, in one query."""
        return await self._participants.participating(user_id, outing_ids)

    async def _own_outing(
        self, user_id: uuid.UUID, outing_id: uuid.UUID
    ) -> OutingDetails:
        details = await self.get(outing_id)
        if details.outing.author_id != user_id:
            raise ForbiddenError(
                OUTING_FORBIDDEN, "Only the author may change the outing"
            )
        return details

    async def _check_event(self, event_id: uuid.UUID | None) -> None:
        if event_id is not None and not await self._events.exists(event_id):
            raise ValidationError(OUTING_EVENT_NOT_FOUND, "Event not found")
