import uuid
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager

from app.application.shared.errors import ExternalServiceError
from app.domain.chat.models import (
    ChatCursor,
    ChatMessage,
    ChatRepositoryPage,
    ChatRoom,
    ChatRoomSummary,
    RoomTarget,
)
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus


class ChatFakes:
    def __init__(self) -> None:
        self.user = uuid.uuid7()
        self.event = uuid.uuid7()
        self.outing = uuid.uuid7()
        self.room = ChatRoom.create(target=RoomTarget.event(self.event))
        # TG-668: the room of an outing, with the same flows as the one of the event
        self.outing_room = ChatRoom.create(target=RoomTarget.outing(self.outing))
        self.participant = True
        # The fake lists the room of the outing only once a test says it exists.
        self.outing_room_listed = False
        self.calls: list[str] = []
        self.messages: list[ChatMessage] = []
        self.published: list[str] = []
        self.subscribed = True
        self.allowed = True
        self.fail_save = False
        self.race_winner: ChatMessage | None = None
        # TG-654: (author, client_message_id) published less than the cooldown ago
        self.recent: set[tuple[uuid.UUID, uuid.UUID]] = set()
        self.fail_recent = False
        self.fail_mark = False
        self.fail_publish = False
        self.missing = False
        self.channels: list[str] = []
        # TG-81 (#711): find_approved hides the messages of a hidden outing (TG-740)
        self.outing_hidden = False
        self.approved_lookups: list[uuid.UUID] = []
        # TG-865: who is told that a room has a new message, in this order
        self.members: dict[RoomTarget, list[uuid.UUID]] = {}
        self.fail_members = False
        self.fail_channels: set[str] = set()

    async def is_subscribed(self, user_id: uuid.UUID, event_id: uuid.UUID) -> bool:
        self.calls.append("subscription")
        return self.subscribed and user_id == self.user and event_id == self.event

    async def is_participant(self, user_id: uuid.UUID, outing_id: uuid.UUID) -> bool:
        self.calls.append("participant")
        return self.participant and user_id == self.user and outing_id == self.outing

    def _missing_error(self, target: RoomTarget) -> NotFoundError:
        return NotFoundError(
            "EVENT_NOT_FOUND" if target.kind == "event" else "OUTING_NOT_FOUND"
        )

    async def get_or_create_room(self, target: RoomTarget) -> ChatRoom:
        self.calls.append("room")
        if self.missing:
            raise self._missing_error(target)
        return self.room if target.kind == "event" else self.outing_room

    async def require_target(self, target: RoomTarget) -> None:
        # The label is the kind: "event" as before, "outing" for TG-668.
        self.calls.append(target.kind)
        if self.missing:
            raise self._missing_error(target)

    async def hit(self, user_id: uuid.UUID) -> bool:
        self.calls.append("rate")
        return self.allowed

    def subscribe(
        self, channel: str
    ) -> AbstractAsyncContextManager[AsyncIterator[str]]:
        raise NotImplementedError

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> ChatMessage | None:
        self.calls.append("find")
        return next(
            (
                m
                for m in self.messages
                if m.author.id == author_id and m.client_message_id == client_message_id
            ),
            None,
        )

    async def was_published_recently(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> bool:
        self.calls.append("recent")
        if self.fail_recent:
            raise ExternalServiceError("REDIS_DOWN")
        return (author_id, client_message_id) in self.recent

    async def mark_published(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> None:
        self.calls.append("mark")
        if self.fail_mark:
            raise ExternalServiceError("REDIS_DOWN")
        self.recent.add((author_id, client_message_id))

    async def find_approved(
        self, message_id: uuid.UUID
    ) -> tuple[ChatMessage, RoomTarget] | None:
        """The stored message and the target of its room if it is approved, not
        hidden and its room is not the one of a hidden outing (TG-81, #711)."""
        self.calls.append("find_approved")
        self.approved_lookups.append(message_id)
        message = next((m for m in self.messages if m.id == message_id), None)
        if (
            message is None
            or message.moderation_status is not ModerationStatus.APPROVED
            or message.hidden
        ):
            return None
        if message.room_id == self.room.id:
            return message, RoomTarget.event(self.event)
        if message.room_id == self.outing_room.id and not self.outing_hidden:
            return message, RoomTarget.outing(self.outing)
        return None

    async def member_ids(self, target: RoomTarget) -> list[uuid.UUID]:
        self.calls.append("members")
        if self.fail_members:
            raise ExternalServiceError("DATABASE_UNAVAILABLE")
        return self.members.get(target, [])

    async def add_message(self, message: ChatMessage) -> ChatMessage:
        self.calls.append("save")
        if self.fail_save:
            raise ExternalServiceError("DATABASE_UNAVAILABLE")
        # A concurrent retry stored its message first: that one is the stored one.
        stored = self.race_winner or message
        self.messages.append(stored)
        return stored

    async def publish(self, channel: str, message: str) -> None:
        self.calls.append("publish")
        if self.fail_publish or channel in self.fail_channels:
            raise ExternalServiceError("REDIS_DOWN")
        self.channels.append(channel)
        self.published.append(message)

    async def page(
        self,
        room_id: uuid.UUID,
        before: ChatCursor | None,
        limit: int,
        reader_id: uuid.UUID | None = None,
    ) -> ChatRepositoryPage:
        # TG-81 (#711): the reader sees the approved messages and her own ones.
        messages = sorted(
            (
                m
                for m in self.messages
                if m.room_id == room_id
                and (
                    reader_id is None
                    or m.moderation_status is ModerationStatus.APPROVED
                    or m.author.id == reader_id
                )
            ),
            key=lambda m: (m.sent_at, m.id),
            reverse=True,
        )
        if before is not None:
            messages = [
                m for m in messages if (m.sent_at, m.id) < (before.sent_at, before.id)
            ]
        selected = messages[:limit]
        return ChatRepositoryPage(
            messages=selected,
            next_cursor=ChatCursor(sent_at=selected[-1].sent_at, id=selected[-1].id)
            if len(messages) > limit
            else None,
        )

    async def list_rooms_of(self, user_id: uuid.UUID) -> list[ChatRoomSummary]:
        if user_id != self.user:
            return []
        rooms = [ChatRoomSummary(room=self.room)] if self.subscribed else []
        if self.outing_room_listed and self.participant:
            rooms.append(ChatRoomSummary(room=self.outing_room))
        return rooms
