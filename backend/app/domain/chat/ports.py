import uuid
from typing import Protocol

from app.domain.chat.models import (
    ChatCursor,
    ChatMessage,
    ChatRepositoryPage,
    ChatRoom,
    ChatRoomSummary,
    RoomTarget,
)


class ChatRepository(Protocol):
    """Durable storage of the rooms and their messages (PostgreSQL)."""

    async def require_target(self, target: RoomTarget) -> None:
        """Check the existence of the event or outing without creating a room.

        Raises:
            NotFoundError: EVENT_NOT_FOUND or OUTING_NOT_FOUND.
        """
        ...

    async def get_or_create_room(self, target: RoomTarget) -> ChatRoom:
        """Return the room of ``target``, creating it if it has none.

        Two requests at once end up with the same room.

        Raises:
            NotFoundError: if the event or outing does not exist.
        """
        ...

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> ChatMessage | None:
        """Return the message ``author_id`` sent with ``client_message_id``, if any.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def add_message(self, message: ChatMessage) -> ChatMessage:
        """Store ``message`` and return the stored one.

        If the author already stored a message with the same ``client_message_id``
        (a concurrent retry), nothing is inserted and that one is returned.

        Raises:
            NotFoundError: if the room of the message does not exist.
            ExternalServiceError: if the database is unavailable.
        """
        ...

    async def find_approved(
        self, message_id: uuid.UUID
    ) -> tuple[ChatMessage, RoomTarget] | None:
        """The message and the target of its room if it is approved and visible."""
        ...

    async def member_ids(self, target: RoomTarget) -> list[uuid.UUID]:
        """Who has the room in her list (``list_rooms_of``): the subscribers of the
        event or the participants of the outing (TG-865)."""
        ...

    async def page(
        self,
        room_id: uuid.UUID,
        before: ChatCursor | None,
        limit: int,
        reader_id: uuid.UUID,
    ) -> ChatRepositoryPage:
        """Return newest first by (sent_at, id), before the exclusive key: the
        approved messages and the own ones of ``reader_id`` (TG-81)."""
        ...

    async def list_rooms_of(self, user_id: uuid.UUID) -> list[ChatRoomSummary]:
        """Return the rooms of the events ``user_id`` is subscribed to and of the
        outings they take part in, each with its latest message."""
        ...


class RepublishGuard(Protocol):
    """Remembers for a while which messages were just published (anti-flood)."""

    async def was_published_recently(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> bool:
        """Return whether the message was marked in the cooldown window.

        Raises:
            ExternalServiceError: if the store is unavailable.
        """
        ...

    async def mark_published(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> None:
        """Mark the message as published now.

        Raises:
            ExternalServiceError: if the store is unavailable.
        """
        ...


class EventSubscriptions(Protocol):
    """Who follows which event (US #53)."""

    async def is_subscribed(self, user_id: uuid.UUID, event_id: uuid.UUID) -> bool:
        """Return whether ``user_id`` is subscribed to ``event_id``."""
        ...


class OutingParticipation(Protocol):
    """Who takes part in which outing (TG-668)."""

    async def is_participant(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> bool:
        """Return whether ``user_id`` takes part in ``outing_id``."""
        ...


class ChatImageStore(Protocol):
    """Where the photos of the chats are kept (TG-949, ADR-0053)."""

    async def save(self, data: bytes) -> str:
        """Check, shrink and re-encode an uploaded photo, and keep it.

        Returns the path of the stored file, relative to the media root.

        Raises:
            ValidationError: ``INVALID_IMAGE`` if it is not a whole JPEG, PNG or WebP.
            ExternalServiceError: ``MEDIA_UNAVAILABLE`` if it cannot be written.
        """
        ...
