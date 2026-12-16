import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    String,
    Table,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy import (
    text as sa_text,
)
from sqlmodel import Field, SQLModel


class ChatRoomRow(SQLModel, table=True):
    """Table ``chat_rooms`` (TG-450, generalised in TG-668). The domain entity is
    ``ChatRoom``; a room hangs from one event or one outing and goes with it."""

    __tablename__ = "chat_rooms"
    __table__: ClassVar[Table]
    __table_args__ = (
        # At most one room per event and per outing; they also serve the lookups.
        UniqueConstraint("event_id"),
        UniqueConstraint("outing_id"),
        CheckConstraint(
            "(event_id IS NOT NULL) <> (outing_id IS NOT NULL)",
            name="exactly_one_target",
        ),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=sa_text("uuidv7()"))
    )
    event_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(
            Uuid(),
            ForeignKey("astronomical_events.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    outing_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(
            Uuid(),
            ForeignKey("outings.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )


class ChatMessageRow(SQLModel, table=True):
    """Table ``chat_messages`` (TG-450). The domain entity is ``ChatMessage``."""

    __tablename__ = "chat_messages"
    __table__: ClassVar[Table]
    __table_args__ = (
        CheckConstraint(
            "moderation_status IN ('pending', 'approved', 'in_review', 'rejected')",
            name="moderation_status",
        ),
        # Safety net on top of the domain (the maximum is the column type,
        # String(1000)): a message has a text or a photo (TG-949).
        CheckConstraint(
            "length(text) >= 1 OR image_path IS NOT NULL", name="text_length"
        ),
        # Idempotency (TG-654): one key per author; it also serves the lookup.
        UniqueConstraint("author_id", "client_message_id"),
        # History by keyset: newest first inside a room (also serves the room FK).
        Index(
            "ix_chat_messages_room_id_sent_at_id",
            "room_id",
            sa_text("sent_at DESC"),
            sa_text("id DESC"),
        ),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=sa_text("uuidv7()"))
    )
    room_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("chat_rooms.id", ondelete="CASCADE"),
            nullable=False,
            # Not indexed alone: the history index starts with it.
        )
    )
    # Index: the cascade on deleting a user looks up by ``author_id``.
    author_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    text: str = Field(sa_column=Column(String(1000), nullable=False))
    # Photo uploaded before the message (TG-949), relative to the media root.
    image_path: str | None = Field(
        default=None, sa_column=Column(String(255), nullable=True)
    )
    # The domain sends the value; the default follows ADR-0023.
    sent_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
    # Idempotency key chosen by the sender (TG-654).
    client_message_id: uuid.UUID = Field(sa_column=Column(Uuid(), nullable=False))
    # Hidden by moderation when a report of it is reviewed (TG-740); the thread keeps it
    # without its text.
    hidden_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=True),
    )
    # Moderation state (TG-81): pending until the moderator decides; the rows that
    # existed before the migration are approved.
    moderation_status: str = Field(
        sa_column=Column(
            String(16), nullable=False, server_default=sa_text("'pending'")
        ),
    )
