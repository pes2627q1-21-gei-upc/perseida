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

from app.domain.reports.errors import (
    REPORT_DETAILS_MAX_LENGTH,
    REPORT_EXCERPT_MAX_LENGTH,
)

# Longer than the longest value of the closed sets below (``direct_message``).
_CLOSED_VALUE_LENGTH = 20


class ContentReportRow(SQLModel, table=True):
    """Table ``content_reports`` (TG-80). The domain entity is ``ContentReport``.

    ``content_id`` points to a row of one of four tables (chat messages, direct
    messages, outings, posts), so it has no foreign key: the report outlives the
    content and keeps its excerpt. Deleting the reporter deletes the report.
    """

    __tablename__ = "content_reports"
    __table__: ClassVar[Table]
    # Closed values as text + named CHECK (ADR-0023).
    __table_args__ = (
        CheckConstraint(
            "content_type IN ('chat_message', 'direct_message', 'outing', 'post')",
            name="content_type",
        ),
        CheckConstraint(
            "reason IN ('spam', 'harassment', 'offensive', 'other')", name="reason"
        ),
        CheckConstraint(
            "status IN ('pending', 'reviewed', 'dismissed')", name="status"
        ),
        # One report per reporter and content; it also serves the cascade on
        # deleting a user (reporter_id is its first column).
        UniqueConstraint(
            "reporter_id",
            "content_type",
            "content_id",
            name="uq_content_reports_reporter_content",
        ),
        # The queue: one status, oldest first, keyset by (created_at, id).
        Index("ix_content_reports_status_created_at_id", "status", "created_at", "id"),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=sa_text("uuidv7()"))
    )
    reporter_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        )
    )
    content_type: str = Field(
        sa_column=Column(String(_CLOSED_VALUE_LENGTH), nullable=False)
    )
    content_id: uuid.UUID = Field(sa_column=Column(Uuid(), nullable=False))
    reason: str = Field(sa_column=Column(String(_CLOSED_VALUE_LENGTH), nullable=False))
    details: str | None = Field(
        default=None,
        sa_column=Column(String(REPORT_DETAILS_MAX_LENGTH), nullable=True),
    )
    content_excerpt: str = Field(
        sa_column=Column(String(REPORT_EXCERPT_MAX_LENGTH), nullable=False)
    )
    # Path of the image of the reported post (TG-741), same size as posts.image_path.
    content_image_path: str | None = Field(
        default=None, sa_column=Column(String(255), nullable=True)
    )
    status: str = Field(sa_column=Column(String(_CLOSED_VALUE_LENGTH), nullable=False))
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
