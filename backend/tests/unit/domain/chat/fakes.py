"""In-memory ports of the chat, for the tests of the service (#442) and the domain."""

import uuid

from app.domain.chat.models import (
    ChatCursor,
    ChatMessage,
    ChatRepositoryPage,
    ChatRoom,
    ChatRoomSummary,
    RoomTarget,
)
from app.domain.shared.moderation import ModerationStatus


class InMemoryChatRepository:
    def __init__(self) -> None:
        self.rooms: dict[RoomTarget, ChatRoom] = {}
        self.messages: list[ChatMessage] = []

    async def require_target(self, target: RoomTarget) -> None:
        """This fake treats every event and outing as existing."""

    async def get_or_create_room(self, target: RoomTarget) -> ChatRoom:
        if target not in self.rooms:
            self.rooms[target] = ChatRoom.create(target=target)
        return self.rooms[target]

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> ChatMessage | None:
        return next(
            (
                m
                for m in self.messages
                if m.author.id == author_id and m.client_message_id == client_message_id
            ),
            None,
        )

    async def add_message(self, message: ChatMessage) -> ChatMessage:
        existing = await self.find_by_client_id(
            message.author.id, message.client_message_id
        )
        if existing is not None:
            return existing
        self.messages.append(message)
        return message

    async def find_approved(
        self, message_id: uuid.UUID
    ) -> tuple[ChatMessage, RoomTarget] | None:
        """TG-81 (#711): the approved, visible message and the target of its room."""
        for message in self.messages:
            if (
                message.id == message_id
                and message.moderation_status is ModerationStatus.APPROVED
                and not message.hidden
            ):
                return next(
                    (
                        (message, target)
                        for target, room in self.rooms.items()
                        if room.id == message.room_id
                    ),
                    None,
                )
        return None

    async def page(
        self,
        room_id: uuid.UUID,
        before: ChatCursor | None,
        limit: int,
        reader_id: uuid.UUID | None = None,
    ) -> ChatRepositoryPage:
        # TG-81 (#711): the reader sees the approved messages and her own ones.
        newest_first = sorted(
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
            newest_first = [
                m
                for m in newest_first
                if (m.sent_at, m.id) < (before.sent_at, before.id)
            ]
        page = newest_first[:limit]
        has_more = len(newest_first) > limit
        return ChatRepositoryPage(
            messages=page,
            next_cursor=ChatCursor(sent_at=page[-1].sent_at, id=page[-1].id)
            if has_more
            else None,
        )

    async def member_ids(self, target: RoomTarget) -> list[uuid.UUID]:
        # Subscriptions and participations live in other ports: nobody here.
        return []

    async def list_rooms_of(self, user_id: uuid.UUID) -> list[ChatRoomSummary]:
        # Subscriptions live in another port: this fake lists every room.
        return [
            ChatRoomSummary(
                room=room,
                last_message=max(
                    (m for m in self.messages if m.room_id == room.id),
                    key=lambda m: (m.sent_at, m.id),
                    default=None,
                ),
            )
            for room in self.rooms.values()
        ]


class CountingRateLimiter:
    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.hits: dict[uuid.UUID, int] = {}

    async def hit(self, user_id: uuid.UUID) -> bool:
        self.hits[user_id] = self.hits.get(user_id, 0) + 1
        return self.hits[user_id] <= self.limit


class StaticSubscriptions:
    def __init__(self, *pairs: tuple[uuid.UUID, uuid.UUID]) -> None:
        self.pairs = set(pairs)

    async def is_subscribed(self, user_id: uuid.UUID, event_id: uuid.UUID) -> bool:
        return (user_id, event_id) in self.pairs
