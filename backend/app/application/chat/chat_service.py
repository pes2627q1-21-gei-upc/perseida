"""Application use cases for the chats of events and outings."""

import json
import logging
import uuid

from app.application.chat.errors import RateLimitedError
from app.application.realtime.errors import PUBSUB_UNAVAILABLE, RATE_LIMITED
from app.application.shared.chat_image_access import require_uploaded_by
from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.errors import ExternalServiceError, ForbiddenError
from app.domain.chat.errors import (
    CHAT_IDEMPOTENCY_CONFLICT,
    CHAT_INVALID_CURSOR,
    CHAT_INVALID_LIMIT,
    CHAT_MESSAGE_TOO_LONG,
    MESSAGE_MAX_LENGTH,
    PAGE_MAX_LIMIT,
)
from app.domain.chat.models import (
    ChatAuthor,
    ChatCursor,
    ChatMessage,
    ChatMessagePage,
    ChatRoom,
    ChatRoomSummary,
    RoomTarget,
)
from app.domain.chat.ports import (
    ChatRepository,
    EventSubscriptions,
    OutingParticipation,
    RepublishGuard,
)
from app.domain.realtime.models import (
    Frame,
    FrameType,
    direct_user_channel,
    room_channel,
)
from app.domain.shared.errors import (
    ConflictError,
    ValidationError,
)
from app.domain.shared.images import media_url
from app.domain.shared.moderation import ModerationStatus
from app.domain.shared.ports import (
    ActivityTracker,
    ChatImageUploads,
    PubSub,
    SendRateLimiter,
)

logger = logging.getLogger(__name__)

# The activity the achievements hear of (TG-862); they count the total themselves.
MESSAGE_SENT = "message_sent"

# A retry of an already published message is republished only after this long
# since the last publish: a client retrying in a loop does not flood the room.
REPUBLISH_COOLDOWN_SECONDS = 10


class ChatService:
    def __init__(
        self,
        repository: ChatRepository,
        subscriptions: EventSubscriptions,
        limiter: SendRateLimiter,
        pubsub: PubSub,
        republish_guard: RepublishGuard,
        *,
        outing_participants: OutingParticipation,
        message_max_length: int = MESSAGE_MAX_LENGTH,
        tracker: ActivityTracker | None = None,
        image_uploads: ChatImageUploads | None = None,
    ) -> None:
        if not 1 <= message_max_length <= MESSAGE_MAX_LENGTH:
            raise ValueError("message_max_length must be between 1 and 1000")
        self._message_max_length = message_max_length
        self._repository = repository
        self._subscriptions = subscriptions
        self._outing_participants = outing_participants
        self._limiter = limiter
        self._pubsub = pubsub
        self._republish_guard = republish_guard
        self._tracker = tracker
        self._image_uploads = image_uploads

    async def get_or_create_room(
        self, user_id: uuid.UUID, target: RoomTarget
    ) -> ChatRoom:
        await self._repository.require_target(target)
        if not await self._has_access(user_id, target):
            raise ForbiddenError("FORBIDDEN")
        return await self._repository.get_or_create_room(target)

    async def _has_access(self, user_id: uuid.UUID, target: RoomTarget) -> bool:
        """Events: subscribers. Outings: participants."""
        if target.kind == "event":
            return await self._subscriptions.is_subscribed(user_id, target.ref_id)
        return await self._outing_participants.is_participant(user_id, target.ref_id)

    async def open_room(
        self, user_id: uuid.UUID, target: RoomTarget
    ) -> ChatRoomSummary:
        """Return the room of the target, as in the list, with its latest message."""
        room = await self.get_or_create_room(user_id, target)
        newest = await self._repository.page(room.id, None, 1, user_id)
        return ChatRoomSummary(
            room=room, last_message=newest.messages[0] if newest.messages else None
        )

    async def send_message(
        self,
        user_id: uuid.UUID,
        target: RoomTarget,
        text: str,
        *,
        client_message_id: uuid.UUID,
        author_name: str | None,
        origin: str | None = None,
        image_path: str | None = None,
    ) -> ChatMessage:
        """Store a pending message, queued for moderation, idempotently.

        A new message is not fanned out here: the moderation worker does it once it
        approves it (``ApprovedMessagePublisher``, TG-81).

        ``client_message_id`` is the sender's idempotency key, unique per author.
        A retry with the same key, room and cleaned text returns the stored
        message without rate limit, moderation or a new row, and republishes it
        only if it is approved, moderation has not hidden it and it was not
        published in the last ``REPUBLISH_COOLDOWN_SECONDS``;
        the same key for another room or text raises ``ConflictError``.

        ``author_name`` is the sender's profile name (``None`` if it has none).

        ``image_path`` is the photo uploaded before (TG-949); a message may be only a
        photo, with an empty ``text``. A retry must carry the same photo. A new
        message may only carry a photo that ``user_id`` uploaded
        (CHAT_IMAGE_NOT_UPLOADED, ValidationError); a retry is not asked again.

        ``origin`` is the id of the sender's connection. It only goes in ``from``
        of the envelope when a retry republishes an approved message, so that the
        sender's own session does not echo it. A new message is fanned out by the
        moderation worker with no origin (``from: null``), so the sender's sessions
        also receive it (the client deduplicates by ``id``).
        """
        room = await self.get_or_create_room(user_id, target)
        message = ChatMessage.create(
            room_id=room.id,
            author=ChatAuthor(id=user_id, name=author_name),
            text=text,
            client_message_id=client_message_id,
            image_path=image_path,
        )
        if len(message.text) > self._message_max_length:
            raise ValidationError(CHAT_MESSAGE_TOO_LONG)
        existing = await self._repository.find_by_client_id(user_id, client_message_id)
        if existing is not None:
            if not _same_content(existing, message, room.id):
                raise ConflictError(CHAT_IDEMPOTENCY_CONFLICT)
            # Only an approved, visible message is fanned out again (TG-740, TG-81).
            if (
                existing.moderation_status is not ModerationStatus.APPROVED
                or existing.hidden
                or await self._was_published_recently(user_id, client_message_id)
            ):
                return existing
            await self._publish(existing, target, origin)
            await self._mark_published(user_id, client_message_id)
            return existing
        if image_path is not None:
            await require_uploaded_by(self._image_uploads, user_id, image_path)
        if not await self._limiter.hit(user_id):
            raise RateLimitedError(RATE_LIMITED)
        stored = await self._repository.add_message(message)
        if not _same_content(stored, message, message.room_id):
            # A concurrent send won the key with another room or text.
            raise ConflictError(CHAT_IDEMPOTENCY_CONFLICT)
        await self._tell(user_id, MESSAGE_SENT)
        return stored

    async def _tell(self, user_id: uuid.UUID, activity: str) -> None:
        # Already stored: the achievements must not fail the request (TG-862).
        if self._tracker is None:
            return
        try:
            await self._tracker.done(user_id, activity)
        except Exception:
            logger.warning(
                "Could not report %s to the achievements", activity, exc_info=True
            )

    async def _was_published_recently(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> bool:
        try:
            return await self._republish_guard.was_published_recently(
                author_id, client_message_id
            )
        except ExternalServiceError as exc:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE) from exc

    async def _mark_published(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> None:
        """Best effort: the message is already out; a retry may republish it."""
        try:
            await self._republish_guard.mark_published(author_id, client_message_id)
        except ExternalServiceError:
            logger.warning("Could not mark the chat message as published")

    async def _publish(
        self, message: ChatMessage, target: RoomTarget, origin: str | None
    ) -> None:
        await publish_message(self._pubsub, message, target, origin)

    async def history(
        self,
        user_id: uuid.UUID,
        target: RoomTarget,
        *,
        before: str | None = None,
        limit: int = PAGE_MAX_LIMIT,
    ) -> ChatMessagePage:
        room = await self.get_or_create_room(user_id, target)
        if not 1 <= limit <= PAGE_MAX_LIMIT:
            raise ValidationError(CHAT_INVALID_LIMIT)
        cursor = None
        if before is not None:
            sent_at, message_id = decode_cursor(before, CHAT_INVALID_CURSOR)
            cursor = ChatCursor(sent_at=sent_at, id=message_id)
        page = await self._repository.page(room.id, cursor, limit, user_id)
        return ChatMessagePage(
            messages=page.messages,
            next_cursor=(
                encode_cursor(page.next_cursor.sent_at, page.next_cursor.id)
                if page.next_cursor
                else None
            ),
        )

    async def list_rooms(self, user_id: uuid.UUID) -> list[ChatRoomSummary]:
        return await self._repository.list_rooms_of(user_id)


def _same_content(stored: ChatMessage, sent: ChatMessage, room_id: uuid.UUID) -> bool:
    """Whether a stored message is the one being sent again (same room, text, photo)."""
    return (
        stored.room_id == room_id
        and stored.text == sent.text
        and stored.image_path == sent.image_path
    )


async def publish_message(
    pubsub: PubSub, message: ChatMessage, target: RoomTarget, origin: str | None
) -> None:
    """Fan the stored message out; on failure it stays stored (history)."""
    room = target.room_name
    frame = Frame(
        type=FrameType.MESSAGE,
        room=room,
        # The key is only meaningful to its author: do not expose it needlessly.
        # A live message is never hidden (TG-740): the frame keeps its fields.
        # TG-81: only the approved is fanned out; the dump excludes the status
        payload={
            **message.model_dump(
                mode="json", exclude={"client_message_id", "hidden", "image_path"}
            ),
            # Only a photo carries it: a text message keeps the frame it always had.
            **(
                {}
                if message.image_path is None
                else {"image_url": media_url(message.image_path)}
            ),
            "moderation_status": message.moderation_status.value,
        },
    )
    envelope = {"from": origin, "frame": frame.model_dump(mode="json")}
    try:
        await pubsub.publish(room_channel(room), json.dumps(envelope))
    except ExternalServiceError as exc:
        raise ExternalServiceError(PUBSUB_UNAVAILABLE) from exc


class ApprovedMessagePublisher:
    """Fans out a chat message once the moderation worker approves it (TG-81)."""

    def __init__(self, repository: ChatRepository, pubsub: PubSub) -> None:
        self._repository = repository
        self._pubsub = pubsub

    async def publish(self, message_id: uuid.UUID) -> None:
        found = await self._repository.find_approved(message_id)
        if found is None:
            return
        message, target = found
        await publish_message(self._pubsub, message, target, None)
        await self._tell_members(target)

    async def _tell_members(self, target: RoomTarget) -> None:
        """Tell each member, on her private channel, that the room has something
        new (TG-865): the chat list is not in any room. Best effort, and it stops
        at the first failure: the list is read again when it is opened."""
        frame = Frame(type=FrameType.CHAT_ACTIVITY, payload={"room": target.room_name})
        envelope = json.dumps(
            {"from": None, "frame": frame.model_dump(mode="json", exclude_none=True)}
        )
        try:
            for user_id in await self._repository.member_ids(target):
                await self._pubsub.publish(direct_user_channel(user_id), envelope)
        except ExternalServiceError as exc:
            logger.warning("chat activity of %s not sent: %s", target.room_name, exc)
