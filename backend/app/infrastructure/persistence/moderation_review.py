import uuid
from datetime import datetime

from pydantic import AwareDatetime
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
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
from sqlalchemy.dialects.postgresql import Insert, insert
from sqlmodel import Field, SQLModel

from app.domain.moderation.models import QueueItem


class ModerationReviewRow(SQLModel, table=True):
    """Table ``moderation_review`` (TG-812): one row per content version sent to
    human review, open while ``decision`` is NULL. Generic like the queue: no
    foreign key to the content and no text."""

    __tablename__ = "moderation_review"
    __table_args__ = (
        CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'post')",
            name="content_type",
        ),
        CheckConstraint("decision IN ('approve', 'reject')", name="decision"),
        # Open (neither) or resolved (both), never half of it.
        CheckConstraint(
            "(decision IS NULL) = (resolved_at IS NULL)", name="decision_pair"
        ),
        CheckConstraint("version >= 1", name="version"),
        UniqueConstraint(
            "content_type",
            "content_id",
            "version",
            name="uq_moderation_review_content_type_content_id_version",
        ),
        # The open reviews, oldest first (keyset by flagged_at, id).
        Index(
            "ix_moderation_review_open",
            "flagged_at",
            "id",
            postgresql_where=sa_text("decision IS NULL"),
        ),
    )

    id: int | None = Field(
        default=None,
        sa_column=Column(BigInteger(), Identity(always=True), primary_key=True),
    )
    content_type: str = Field(sa_column=Column(String(32), nullable=False))
    content_id: uuid.UUID = Field(sa_column=Column(Uuid(), nullable=False))
    version: int = Field(sa_column=Column(Integer(), nullable=False))
    category: str | None = Field(
        default=None, sa_column=Column(String(), nullable=True)
    )
    flagged_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    decision: str | None = Field(
        default=None, sa_column=Column(String(16), nullable=True)
    )
    resolved_by: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
        ),
    )
    resolved_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )


def open_review_statement(
    item: QueueItem, flagged_at: AwareDatetime, category: str | None
) -> Insert:
    """Leave the version for a moderator; a second time keeps the first row. The
    content adapters run it in the transaction that applies the verdict."""
    return (
        insert(ModerationReviewRow)
        .values(
            content_type=item.kind.value,
            content_id=item.content_id,
            version=item.version,
            category=category,
            flagged_at=flagged_at,
        )
        .on_conflict_do_nothing(
            index_elements=["content_type", "content_id", "version"]
        )
    )
