import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    String,
    Uuid,
)
from sqlalchemy import (
    text as sa_text,
)
from sqlmodel import Field, SQLModel


class StoryRow(SQLModel, table=True):
    """Table ``event_stories``. Persistence model for the 24-hour stories (TG-68)."""

    __tablename__ = "event_stories"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'in_review')", name="status"
        ),
        # The stories of an event still alive at a given instant (list_visible).
        Index("ix_event_stories_event_id_expires_at", "event_id", "expires_at"),
        # The expired stories of every event (purge_expired), which has no event.
        Index("ix_event_stories_expires_at", "expires_at"),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=sa_text("uuidv7()"))
    )
    event_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("astronomical_events.id", ondelete="CASCADE"),
            nullable=False,
            # Not indexed alone: ix_event_stories_event_id_expires_at starts with it.
        )
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            # The ON DELETE CASCADE of a user looks her stories up by it.
            index=True,
        )
    )
    # Path under the media root, e.g. stories/<uuid>.jpg.
    image_path: str = Field(sa_column=Column(String(255), nullable=False))
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
    expires_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    # Closed set guarded by the CHECK; no length so a new state needs no ALTER TYPE.
    status: str = Field(sa_column=Column(String(), nullable=False))
