"""Application use cases for the direct chat between two users (US #65)."""

import logging
import uuid

from app.application.direct_chat.models import (
    ConversationOverview,
    DirectHistoryPage,
)
from app.application.shared.chat_image_access import require_uploaded_by
from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.error_codes import RATE_LIMITED, USER_NOT_FOUND
from app.application.shared.errors import (
    ForbiddenError,
    RateLimitedError,
)
from app.domain.direct_chat.errors import (
    CANNOT_MESSAGE_SELF,
    CONVERSATION_NOT_FOUND,
    DIRECT_IDEMPOTENCY_CONFLICT,
    USER_BLOCKED,
    VALIDATION_ERROR,
)
from app.domain.direct_chat.models import (
    ConversationSummary,
    DirectConversation,
    DirectCursor,
    DirectMessage,
    DirectMessageKind,
    UserBlock,
)
from app.domain.direct_chat.ports import (
    ChatUserDirectory,
    DirectConversationRepository,
    DirectMessageBroadcaster,
    DirectMessageRepository,
    PushNotifier,
    UserBlockRepository,
)
from app.domain.shared.errors import (
    BusinessRuleViolation,
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.domain.shared.moderation import ModerationStatus
from app.domain.shared.ports import (
    ActivityTracker,
    ChatImageUploads,
    SendRateLimiter,
)

# Namespace of the idempotency keys of the minigame messages: one message per
# challenge and kind, whatever the retries.
logger = logging.getLogger(__name__)

# The activity the achievements hear of (TG-862); they count the total themselves.
MESSAGE_SENT = "message_sent"

PREVIEW_MAX_LENGTH = 100
HISTORY_DEFAULT_LIMIT = 50
HISTORY_MAX_LIMIT = 50


def _preview(text: str) -> str:
    if len(text) <= PREVIEW_MAX_LENGTH:
        return text
    return text[: PREVIEW_MAX_LENGTH - 1] + "…"


class DirectChatService:
    def __init__(
        self,
        conversations: DirectConversationRepository,
        messages: DirectMessageRepository,
        blocks: UserBlockRepository,
        users: ChatUserDirectory,
        limiter: SendRateLimiter,
        broadcaster: DirectMessageBroadcaster,
        push: PushNotifier,
        *,
        tracker: ActivityTracker | None = None,
        image_uploads: ChatImageUploads | None = None,
    ) -> None:
        self._conversations = conversations
        self._messages = messages
        self._blocks = blocks
        self._users = users
        self._limiter = limiter
        self._broadcaster = broadcaster
        self._push = push
        self._tracker = tracker
        self._image_uploads = image_uploads

    async def open_conversation(
        self, user_id: uuid.UUID, other_user_id: uuid.UUID
    ) -> tuple[DirectConversation, bool]:
        """Return the conversation of the two users and whether it was just created.

        Raises:
            BusinessRuleViolation: CANNOT_MESSAGE_SELF if both are the same user.
            NotFoundError: USER_NOT_FOUND if the other user does not exist.
        """
        if user_id == other_user_id:
            raise BusinessRuleViolation(
                CANNOT_MESSAGE_SELF, "A user cannot talk to themselves"
            )
        if not await self._users.exists(other_user_id):
            raise NotFoundError(USER_NOT_FOUND, "The user does not exist")
        return await self._conversations.get_or_create(user_id, other_user_id)

    async def send_message(
        self,
        user_id: uuid.UUID,
        conversation_id: uuid.UUID,
        text: str,
        *,
        client_message_id: uuid.UUID,
        origin: str | None = None,
        image_path: str | None = None,
    ) -> DirectMessage:
        """Validate and accept a message and its delivery intent atomically.

        Order: participant, blocks (both ways), text validation, idempotency, rate
        limit, then atomically store the message (pending), its delivery intent and
        its moderation queue item. It is not moderated here (TG-81).
        A retry with the same ``client_message_id`` returns the stored message;
        the outbox worker retries pending delivery independently.

        ``origin`` is the id of the sender's connection (not echoed back to it).

        ``image_path`` is the photo uploaded before (TG-949); a message may be only a
        photo, with an empty ``text``. A retry must carry the same photo. A new
        message may only carry a photo that ``user_id`` uploaded.

        Raises:
            NotFoundError: CONVERSATION_NOT_FOUND if it does not exist or
                ``user_id`` is not a participant.
            ForbiddenError: USER_BLOCKED if either user blocks the other.
            ValidationError: VALIDATION_ERROR for an empty or too long text.
            ConflictError: DIRECT_IDEMPOTENCY_CONFLICT if the key was used with
                another conversation or text.
            ValidationError: CHAT_IMAGE_NOT_UPLOADED if the photo was not uploaded by
                ``user_id`` (or its claim expired).
            RateLimitedError: RATE_LIMITED if the sender sent too much.
            ExternalServiceError: if the limiter, the registry of uploads or a store
                is unavailable.
        """
        conversation = await self._participant_conversation(user_id, conversation_id)
        recipient_id = conversation.other_participant(user_id)
        await self._ensure_not_blocked(user_id, recipient_id)
        message = DirectMessage.create(
            conversation_id=conversation.id,
            sender_id=user_id,
            text=text,
            client_message_id=client_message_id,
            image_path=image_path,
        )
        stored = await self._messages.find_by_client_id(user_id, client_message_id)
        new = stored is None
        if stored is None:
            stored = await self._store(message, origin=origin)
        if (
            stored.conversation_id != message.conversation_id
            or stored.text != message.text
            or stored.image_path != message.image_path
        ):
            raise ConflictError(DIRECT_IDEMPOTENCY_CONFLICT)
        if new:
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

    async def post_minigame_message(
        self,
        sender_id: uuid.UUID,
        recipient_id: uuid.UUID,
        *,
        kind: DirectMessageKind,
        challenge_id: uuid.UUID,
        text: str,
    ) -> DirectMessage | None:
        """Post a minigame message (TG-97) in the conversation of the two users.

        The server writes the text, so it skips the rate limit and the moderation:
        it is stored approved (TG-81) and delivered at once.
        One message per ``(challenge_id, kind)`` makes it idempotent: a retry returns
        the stored message. Its ``client_message_id`` is random, so no message a
        client sends can take its place (review of PR #279). Delivery and push go
        through the outbox, as any message.

        Returns None, posting nothing, if either user blocks the other.

        Raises:
            ValueError: for a ``kind`` that is not a minigame one.
            ExternalServiceError: if a store is unavailable.
        """
        if kind is DirectMessageKind.TEXT:
            raise ValueError("A minigame message needs a minigame kind")
        conversation, _ = await self._conversations.get_or_create(
            sender_id, recipient_id
        )
        message = DirectMessage.create(
            conversation_id=conversation.id,
            sender_id=sender_id,
            text=text,
            client_message_id=uuid.uuid7(),
            kind=kind,
            minigame_challenge_id=challenge_id,
        ).model_copy(update={"moderation_status": ModerationStatus.APPROVED})
        try:
            await self._ensure_not_blocked(sender_id, recipient_id)
            return await self._messages.add(message, origin=None)
        except ForbiddenError:
            # A block (also one that races with the post): nothing is posted.
            return None

    async def typing_recipient(
        self, user_id: uuid.UUID, conversation_id: uuid.UUID
    ) -> uuid.UUID:
        """Return who must be told that ``user_id`` is typing.

        Ephemeral signal: nothing is stored, so it takes no pair lock; a block
        racing with it at worst lets one frame through.

        Raises:
            NotFoundError: CONVERSATION_NOT_FOUND if it does not exist or
                ``user_id`` is not a participant.
            ForbiddenError: USER_BLOCKED if either user blocks the other.
            ExternalServiceError: if the database is unavailable.
        """
        conversation = await self._participant_conversation(user_id, conversation_id)
        recipient_id = conversation.other_participant(user_id)
        await self._ensure_not_blocked(user_id, recipient_id)
        return recipient_id

    async def _ensure_not_blocked(
        self, user_id: uuid.UUID, recipient_id: uuid.UUID
    ) -> None:
        # Either direction blocks the conversation; the history is kept.
        if await self._blocks.is_blocked(
            recipient_id, user_id
        ) or await self._blocks.is_blocked(user_id, recipient_id):
            raise ForbiddenError(USER_BLOCKED, "The conversation is blocked")

    async def _store(
        self, message: DirectMessage, *, origin: str | None
    ) -> DirectMessage:
        if message.image_path is not None:
            await require_uploaded_by(
                self._image_uploads, message.sender_id, message.image_path
            )
        # Fail closed: a limiter that is down propagates before anything is stored.
        if not await self._limiter.hit(message.sender_id):
            raise RateLimitedError(RATE_LIMITED)
        return await self._messages.add(message, origin=origin)

    async def list_conversations(
        self, user_id: uuid.UUID
    ) -> list[ConversationOverview]:
        """Return the conversations of ``user_id``, newest activity first.

        Two port calls whatever the number of conversations: the summaries and
        which of the other participants the user blocks.

        Raises:
            ExternalServiceError: if a store is unavailable.
        """
        summaries = await self._conversations.summaries_of(user_id)
        others = {s.conversation.other_participant(user_id) for s in summaries}
        blocked = await self._blocks.blocked_among(user_id, others)
        return [self._overview(s, user_id, blocked) for s in summaries]

    @staticmethod
    def _overview(
        summary: ConversationSummary, user_id: uuid.UUID, blocked: set[uuid.UUID]
    ) -> ConversationOverview:
        conversation = summary.conversation
        last = summary.last_message
        other_id = conversation.other_participant(user_id)
        return ConversationOverview(
            conversation_id=conversation.id,
            other_user_id=other_id,
            other_display_name=summary.other_display_name,
            other_avatar_url=summary.other_avatar_url,
            last_message_preview=(
                None if last is None else "" if last.hidden else _preview(last.text)
            ),
            last_message_hidden=last is not None and last.hidden,
            last_message_has_image=(
                last is not None and last.image_path is not None and not last.hidden
            ),
            last_message_at=last.sent_at if last else None,
            last_message_sender_id=last.sender_id if last else None,
            last_message_moderation_status=last.moderation_status if last else None,
            last_message_kind=last.kind if last else None,
            unread_count=summary.unread_count,
            blocked_by_me=other_id in blocked,
            created_at=conversation.created_at,
        )

    async def get_history(
        self,
        user_id: uuid.UUID,
        conversation_id: uuid.UUID,
        *,
        before: str | None = None,
        limit: int = HISTORY_DEFAULT_LIMIT,
    ) -> DirectHistoryPage:
        """Return a page of the history, newest first. Blocks do not hide it.

        Raises:
            NotFoundError: CONVERSATION_NOT_FOUND if it does not exist or
                ``user_id`` is not a participant.
            ValidationError: VALIDATION_ERROR if ``limit`` is not in 1..50 or
                ``before`` is not a valid cursor.
            ExternalServiceError: if the database is unavailable.
        """
        await self._participant_conversation(user_id, conversation_id)
        if not 1 <= limit <= HISTORY_MAX_LIMIT:
            raise ValidationError(
                VALIDATION_ERROR,
                f"The limit must be between 1 and {HISTORY_MAX_LIMIT}",
            )
        cursor = None
        if before is not None:
            sent_at, id_ = decode_cursor(before, VALIDATION_ERROR)
            cursor = DirectCursor(sent_at=sent_at, id=id_)
        page = await self._messages.page(conversation_id, cursor, limit, user_id)
        next_cursor = page.next_cursor
        return DirectHistoryPage(
            items=page.messages,
            next_cursor=(
                encode_cursor(next_cursor.sent_at, next_cursor.id)
                if next_cursor is not None
                else None
            ),
        )

    async def mark_read_through(
        self, user_id: uuid.UUID, conversation_id: uuid.UUID, message_id: uuid.UUID
    ) -> None:
        """Mark only the messages through the one the participant has loaded."""
        await self._participant_conversation(user_id, conversation_id)
        await self._conversations.mark_read_through(
            conversation_id, user_id, message_id
        )

    async def block_user(self, user_id: uuid.UUID, other_user_id: uuid.UUID) -> None:
        """Block ``other_user_id``: idempotent; the history is kept.

        Raises:
            BusinessRuleViolation: CANNOT_MESSAGE_SELF if both are the same user.
            NotFoundError: USER_NOT_FOUND if the other user does not exist.
            ExternalServiceError: if a store is unavailable.
        """
        user_block = UserBlock.create(user_id, other_user_id)
        if not await self._users.exists(other_user_id):
            raise NotFoundError(USER_NOT_FOUND, "The user does not exist")
        await self._blocks.block(user_block)

    async def unblock_user(self, user_id: uuid.UUID, other_user_id: uuid.UUID) -> None:
        """Remove the block, if any. Idempotent; does not check the user exists.

        Raises:
            ExternalServiceError: if the database is unavailable.
        """
        await self._blocks.unblock(user_id, other_user_id)

    async def _participant_conversation(
        self, user_id: uuid.UUID, conversation_id: uuid.UUID
    ) -> DirectConversation:
        conversation = await self._conversations.get(conversation_id)
        if conversation is None or not conversation.has_participant(user_id):
            raise NotFoundError(
                CONVERSATION_NOT_FOUND, "The conversation does not exist"
            )
        return conversation
