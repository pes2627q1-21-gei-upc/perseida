import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    Identity,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy import (
    text as sa_text,
)
from sqlalchemy.dialects.postgresql import Insert, insert
from sqlmodel import Field, SQLModel

from app.domain.moderation.models import ContentKind


class ModerationQueueRow(SQLModel, table=True):
    """Table ``moderation_queue`` (TG-81): one row per content version waiting to
    be moderated. Generic: no foreign keys and no text (the text is read from the
    content table when the item is processed)."""

    __tablename__ = "moderation_queue"
    __table_args__ = (
        CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'post', 'story')",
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


def enqueue_statement(kind: ContentKind, content_id: uuid.UUID, version: int) -> Insert:
    """Idempotent insert of a content version into the queue. The content
    repositories run it in the transaction that saves the content (TG-81)."""
    return (
        insert(ModerationQueueRow)
        .values(content_type=kind.value, content_id=content_id, version=version)
        .on_conflict_do_nothing(
            index_elements=["content_type", "content_id", "version"]
        )
    )
