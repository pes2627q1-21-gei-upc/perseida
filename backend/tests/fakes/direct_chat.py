"""In-memory ports of the direct chat, for the tests of the service and the domain."""

import uuid
from collections.abc import Collection
from datetime import datetime, timedelta

from app.application.shared.errors import ExternalServiceError
from app.domain.direct_chat.errors import CONVERSATION_NOT_FOUND
from app.domain.direct_chat.models import (
    ConversationSummary,
    DirectConversation,
    DirectCursor,
    DirectMessage,
    DirectMessageKind,
    DirectMessagePage,
    UserBlock,
)
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus
from tests.fakes.chat import ChatFakes


def _visible_to(message: DirectMessage, reader_id: uuid.UUID) -> bool:
    return (
        message.moderation_status is ModerationStatus.APPROVED
        or message.sender_id == reader_id
    )


class InMemoryDirectConversationRepository:
    def __init__(self) -> None:
        self.conversations: dict[uuid.UUID, DirectConversation] = {}
        # Wired by the harness: the summaries need the messages of every conversation.
        self.message_source: InMemoryDirectMessageRepository | None = None
        self.summaries_calls = 0

    async def get_or_create(
        self, user_a_id: uuid.UUID, user_b_id: uuid.UUID
    ) -> tuple[DirectConversation, bool]:
        candidate = DirectConversation.create(user_a_id, user_b_id)
        for existing in self.conversations.values():
            if (existing.user_a_id, existing.user_b_id) == (
                candidate.user_a_id,
                candidate.user_b_id,
            ):
                return existing, False
        self.conversations[candidate.id] = candidate
        return candidate, True

    async def get(self, conversation_id: uuid.UUID) -> DirectConversation | None:
        return self.conversations.get(conversation_id)

    async def mark_read_through(
        self, conversation_id: uuid.UUID, user_id: uuid.UUID, message_id: uuid.UUID
    ) -> DirectConversation:
        assert self.message_source is not None
        message = next(
            (
                m
                for m in self.message_source.messages
                if m.id == message_id and m.conversation_id == conversation_id
            ),
            None,
        )
        if message is None:
            raise NotFoundError(
                CONVERSATION_NOT_FOUND, "The conversation or message does not exist"
            )
        updated = self.conversations[conversation_id].mark_read(
            user_id, message.sent_at
        )
        self.conversations[conversation_id] = updated
        return updated

    async def list_of(self, user_id: uuid.UUID) -> list[DirectConversation]:
        return [c for c in self.conversations.values() if c.has_participant(user_id)]

    async def summaries_of(self, user_id: uuid.UUID) -> list[ConversationSummary]:
        self.summaries_calls += 1
        assert self.message_source is not None
        summaries = []
        for conversation in await self.list_of(user_id):
            # TG-81 (#711): what the other has not got approved is not shown to
            # this user, nor counted as unread.
            own = sorted(
                (
                    m
                    for m in self.message_source.messages
                    if m.conversation_id == conversation.id and _visible_to(m, user_id)
                ),
                key=lambda m: (m.sent_at, m.id),
            )
            summaries.append(
                ConversationSummary(
                    conversation=conversation,
                    last_message=own[-1] if own else None,
                    unread_count=sum(
                        conversation.is_unread_for(user_id, m) for m in own
                    ),
                )
            )
        return sorted(
            summaries,
            key=lambda s: (
                s.last_message.sent_at if s.last_message else s.conversation.created_at,
                s.last_message.id if s.last_message else s.conversation.id,
            ),
            reverse=True,
        )


class InMemoryDirectMessageRepository:
    def __init__(self) -> None:
        self.messages: list[DirectMessage] = []
        self.outbox: list[tuple[DirectMessage, str | None]] = []

    async def find_by_client_id(
        self, sender_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> DirectMessage | None:
        return next(
            (
                m
                for m in self.messages
                if m.sender_id == sender_id and m.client_message_id == client_message_id
            ),
            None,
        )

    def _minigame_twin(self, message: DirectMessage) -> DirectMessage | None:
        """Like the real repository: one minigame message per challenge and kind."""
        if message.kind is DirectMessageKind.TEXT:
            return None
        return next(
            (
                m
                for m in self.messages
                if m.minigame_challenge_id == message.minigame_challenge_id
                and m.kind is message.kind
            ),
            None,
        )

    async def add(
        self, message: DirectMessage, *, origin: str | None = None
    ) -> DirectMessage:
        if message.kind is not DirectMessageKind.TEXT:
            twin = self._minigame_twin(message)
            if twin is not None:
                return twin
        else:
            existing = await self.find_by_client_id(
                message.sender_id, message.client_message_id
            )
            if existing is not None:
                return existing
        # Like the real repository: ``sent_at`` is strictly increasing per conversation.
        latest = max(
            (
                m.sent_at
                for m in self.messages
                if m.conversation_id == message.conversation_id
            ),
            default=None,
        )
        if latest is not None and message.sent_at <= latest:
            message = message.model_copy(
                update={"sent_at": latest + timedelta(microseconds=1)}
            )
        self.messages.append(message)
        self.outbox.append((message, origin))
        return message

    async def page(
        self,
        conversation_id: uuid.UUID,
        before: DirectCursor | None,
        limit: int,
        reader_id: uuid.UUID | None = None,
    ) -> DirectMessagePage:
        # TG-81 (#711): the reader sees the approved messages and her own ones.
        # Without a reader nothing is filtered, so the tests of the filter catch a
        # service that forgets to pass it.
        newest_first = sorted(
            (
                m
                for m in self.messages
                if m.conversation_id == conversation_id
                and (reader_id is None or _visible_to(m, reader_id))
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
        return DirectMessagePage(
            messages=page,
            next_cursor=DirectCursor(sent_at=page[-1].sent_at, id=page[-1].id)
            if has_more
            else None,
        )

    async def count_unread(
        self, conversation_id: uuid.UUID, user_id: uuid.UUID, since: datetime | None
    ) -> int:
        return sum(
            1
            for m in self.messages
            if m.conversation_id == conversation_id
            and m.sender_id != user_id
            # Only approved content counts, like the adapter (TG-81, #711).
            and m.moderation_status is ModerationStatus.APPROVED
            and (since is None or m.sent_at > since)
        )


class InMemoryUserBlockRepository:
    def __init__(self) -> None:
        self.blocks: set[tuple[uuid.UUID, uuid.UUID]] = set()
        self.blocked_among_calls = 0

    async def block(self, user_block: UserBlock) -> None:
        self.blocks.add((user_block.blocker_id, user_block.blocked_id))

    async def unblock(self, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> None:
        self.blocks.discard((blocker_id, blocked_id))

    async def is_blocked(self, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> bool:
        return (blocker_id, blocked_id) in self.blocks

    async def blocked_among(
        self, blocker_id: uuid.UUID, user_ids: Collection[uuid.UUID]
    ) -> set[uuid.UUID]:
        self.blocked_among_calls += 1
        return {u for u in user_ids if (blocker_id, u) in self.blocks}


class RecordingPushNotifier:
    def __init__(self) -> None:
        self.sent: list[tuple[uuid.UUID, DirectMessage]] = []
        self.fail = False

    async def notify(self, recipient_id: uuid.UUID, message: DirectMessage) -> None:
        if self.fail:
            raise RuntimeError("push provider down")
        self.sent.append((recipient_id, message))


class FakeChatUserDirectory:
    """Existing users; a deleted or unknown user is simply not in the set."""

    def __init__(self, log: list[str] | None = None) -> None:
        self.existing: set[uuid.UUID] = set()
        self.log = log if log is not None else []

    async def exists(self, user_id: uuid.UUID) -> bool:
        self.log.append("directory")
        return user_id in self.existing


class FakeDirectMessageBroadcaster:
    """Records every delivery; ``recipients`` is what deliver reports as connected."""

    def __init__(self, log: list[str] | None = None) -> None:
        self.log = log if log is not None else []
        self.fail = False
        self.recipients = 1
        self.calls: list[tuple[DirectMessage, uuid.UUID, str | None]] = []

    async def deliver(
        self, message: DirectMessage, *, recipient_id: uuid.UUID, origin: str | None
    ) -> int:
        self.log.append("deliver")
        if self.fail:
            raise ExternalServiceError("PUBSUB_UNAVAILABLE")
        self.calls.append((message, recipient_id, origin))
        return self.recipients


class _LoggedMessages(InMemoryDirectMessageRepository):
    def __init__(self, log: list[str]) -> None:
        super().__init__()
        self.log = log

    async def find_by_client_id(
        self, sender_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> DirectMessage | None:
        self.log.append("find")
        return await super().find_by_client_id(sender_id, client_message_id)

    async def add(
        self, message: DirectMessage, *, origin: str | None = None
    ) -> DirectMessage:
        self.log.append("save")
        twin = self._minigame_twin(message)
        if twin is not None:
            return twin
        # The base ``add`` would go through the overridden ``find_by_client_id``
        # and log a second "find": call the base lookup explicitly.
        existing = await InMemoryDirectMessageRepository.find_by_client_id(
            self, message.sender_id, message.client_message_id
        )
        if existing is not None and message.kind is DirectMessageKind.TEXT:
            return existing
        self.messages.append(message)
        self.outbox.append((message, origin))
        return message


class _LoggedBlocks(InMemoryUserBlockRepository):
    def __init__(self, log: list[str]) -> None:
        super().__init__()
        self.log = log

    async def is_blocked(self, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> bool:
        self.log.append("block")
        return await super().is_blocked(blocker_id, blocked_id)


class _Chat(ChatFakes):
    """Limiter of the event chat, with a way to make the limiter fail."""

    def __init__(self) -> None:
        super().__init__()
        self.fail_rate = False

    async def hit(self, user_id: uuid.UUID) -> bool:
        if self.fail_rate:
            self.calls.append("rate")
            raise ExternalServiceError("REDIS_UNAVAILABLE")
        return await super().hit(user_id)


class DirectChatHarness:
    """Every port of the direct chat service, all writing to one ordered ``log``.

    The limiter is that of ``ChatFakes`` (flag ``allowed``); it logs ``"rate"`` into
    the same list.
    """

    def __init__(self) -> None:
        self.log: list[str] = []
        self.conversations = InMemoryDirectConversationRepository()
        self.messages = _LoggedMessages(self.log)
        self.conversations.message_source = self.messages
        self.blocks = _LoggedBlocks(self.log)
        self.users = FakeChatUserDirectory(self.log)
        self.broadcaster = FakeDirectMessageBroadcaster(self.log)
        self.push = RecordingPushNotifier()
        self.chat = _Chat()
        self.chat.calls = self.log
