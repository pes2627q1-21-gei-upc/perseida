import uuid
from datetime import UTC, datetime
from typing import Literal, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.domain.chat.errors import (
    CHAT_MESSAGE_EMPTY,
    CHAT_MESSAGE_TOO_LONG,
    MESSAGE_MAX_LENGTH,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.images import INVALID_IMAGE, is_chat_image_path
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.domain.shared.text import clean_user_text, has_visible_text


class RoomTarget(BaseModel):
    """What a chat room hangs from: an event or an outing, by id."""

    model_config = ConfigDict(frozen=True)

    kind: Literal["event", "outing"]
    ref_id: uuid.UUID

    @classmethod
    def event(cls, event_id: uuid.UUID) -> RoomTarget:
        """Target of the room of an event."""
        return cls(kind="event", ref_id=event_id)

    @classmethod
    def outing(cls, outing_id: uuid.UUID) -> RoomTarget:
        """Target of the room of an outing."""
        return cls(kind="outing", ref_id=outing_id)

    @property
    def room_name(self) -> str:
        """Name of the WebSocket room (``chat:<kind>:<id>``)."""
        # The prefixes mirror app.domain.realtime.models (the chat domain may not
        # import another feature); the unit tests pin both sides to the same names.
        return f"chat:{self.kind}:{self.ref_id}"


class ChatRoom(BaseModel):
    """The chat room of an event or of an outing: at most one per target."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    event_id: uuid.UUID | None
    outing_id: uuid.UUID | None
    created_at: AwareDatetime

    @model_validator(mode="after")
    def _exactly_one_target(self) -> ChatRoom:
        if (self.event_id is None) == (self.outing_id is None):
            raise ValueError("a room hangs from exactly one event or one outing")
        return self

    @property
    def kind(self) -> Literal["event", "outing"]:
        return "event" if self.event_id is not None else "outing"

    @property
    def target(self) -> RoomTarget:
        if self.event_id is not None:
            return RoomTarget.event(self.event_id)
        assert self.outing_id is not None
        return RoomTarget.outing(self.outing_id)

    @classmethod
    def create(cls, *, target: RoomTarget) -> ChatRoom:
        """Open the room of ``target``."""
        return cls(
            id=uuid.uuid7(),
            event_id=target.ref_id if target.kind == "event" else None,
            outing_id=target.ref_id if target.kind == "outing" else None,
            created_at=datetime.now(UTC),
        )


class ChatAuthor(BaseModel):
    """The author of a chat message.

    ``name`` is the profile name, or ``None`` when the account has none: the email
    is personal data and is never shown to the room.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    name: str | None


class ChatMessage(BaseModel):
    """A message sent by a user to a room: a text, a photo or both (TG-949).
    Messages are never edited."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    room_id: uuid.UUID
    author: ChatAuthor
    # Empty when the message is only a photo.
    text: str
    # Path of the photo (``chat/<uuid>.jpg|png``) uploaded before the message.
    image_path: str | None = None
    sent_at: AwareDatetime
    # Idempotency key chosen by the sender: unique per author, so a retry of the
    # same send never stores a second message (it is not published to the room).
    client_message_id: uuid.UUID
    # Hidden by moderation (TG-740): it stays in the thread, but its text is never
    # shown to anyone.
    hidden: bool = False
    # Excluded from dumps so it reaches neither the published frames nor the
    # inserts: the repository saves and reads it explicitly (TG-81).
    moderation_status: ModerationStatus = Field(
        default=ModerationStatus.PENDING, exclude=True
    )

    def apply_verdict(self, verdict: Verdict) -> Self:
        """Return a copy with the status resolved by ``verdict``."""
        status = self.moderation_status.after(verdict)
        return self.model_copy(update={"moderation_status": status})

    @field_validator("text")
    @classmethod
    def _clean_text(cls, value: str) -> str:
        cleaned = clean_user_text(value)
        if not has_visible_text(cleaned):
            # Only a photo may have no text: ``_text_or_photo`` checks it.
            return ""
        if len(cleaned) > MESSAGE_MAX_LENGTH:
            raise ValidationError(
                CHAT_MESSAGE_TOO_LONG,
                f"Message must have at most {MESSAGE_MAX_LENGTH} characters",
            )
        return cleaned

    @field_validator("image_path")
    @classmethod
    def _stored_photo(cls, value: str | None) -> str | None:
        if value is not None and not is_chat_image_path(value):
            raise ValidationError(INVALID_IMAGE, "The photo is not an uploaded one")
        return value

    @model_validator(mode="after")
    def _text_or_photo(self) -> Self:
        if not self.text and self.image_path is None:
            raise ValidationError(CHAT_MESSAGE_EMPTY, "Message must not be empty")
        return self

    @classmethod
    def create(
        cls,
        *,
        room_id: uuid.UUID,
        author: ChatAuthor,
        text: str,
        client_message_id: uuid.UUID,
        image_path: str | None = None,
    ) -> ChatMessage:
        """Build a new message; the server sets its id and ``sent_at``."""
        return cls(
            id=uuid.uuid7(),
            room_id=room_id,
            author=author,
            text=text,
            image_path=image_path,
            sent_at=datetime.now(UTC),
            client_message_id=client_message_id,
        )


class ChatCursor(BaseModel):
    """Exclusive history position, ordered by timestamp and id."""

    model_config = ConfigDict(frozen=True)
    sent_at: AwareDatetime
    id: uuid.UUID


class ChatMessagePage(BaseModel):
    """One page of a room's history, newest first.

    ``next_cursor`` is an opaque cursor, or None when there are no older messages.
    """

    model_config = ConfigDict(frozen=True)

    messages: list[ChatMessage]
    next_cursor: str | None = None


class ChatRoomSummary(BaseModel):
    """A room of the list of a user, with its latest message if it has any."""

    model_config = ConfigDict(frozen=True)

    room: ChatRoom
    last_message: ChatMessage | None = None


class ChatRepositoryPage(BaseModel):
    """Repository page with a decoded key for the next page."""

    model_config = ConfigDict(frozen=True)
    messages: list[ChatMessage]
    next_cursor: ChatCursor | None = None
