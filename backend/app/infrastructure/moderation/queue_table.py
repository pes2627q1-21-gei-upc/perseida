import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    Identity,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy import (
    text as sa_text,
)
from sqlmodel import Field, SQLModel


class ModerationQueueRow(SQLModel, table=True):
    """Table ``moderation_queue`` (TG-81): one row per content version waiting to
    be moderated. Generic: no foreign keys and no text (the text is read from the
    content table when the item is processed)."""

    __tablename__ = "moderation_queue"
    __table_args__ = (
        CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'post')",
            name="content_type",
        ),
        CheckConstraint("version >= 1", name="version"),
        CheckConstraint("attempts >= 0", name="attempts"),
        UniqueConstraint(
            "content_type",
            "content_id",
            "version",
            name="uq_moderation_queue_content_type_content_id_version",
        ),
        # Due items in arrival order: WHERE next_attempt_at <= now() ORDER BY id.
        Index("ix_moderation_queue_next_attempt_at_id", "next_attempt_at", "id"),
    )

    id: int | None = Field(
        default=None,
        sa_column=Column(BigInteger(), Identity(always=True), primary_key=True),
    )
    content_type: str = Field(sa_column=Column(String(32), nullable=False))
    content_id: uuid.UUID = Field(sa_column=Column(Uuid(), nullable=False))
    version: int = Field(
        sa_column=Column(Integer(), nullable=False, server_default=sa_text("1"))
    )
    attempts: int = Field(
        sa_column=Column(Integer(), nullable=False, server_default=sa_text("0"))
    )
    next_attempt_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
