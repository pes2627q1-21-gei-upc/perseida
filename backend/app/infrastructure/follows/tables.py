import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Table,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlmodel import Field, SQLModel


class FollowRow(SQLModel, table=True):
    """Table ``follows`` (TG-62). The domain entity is ``Follow``; deleting either
    user deletes the row."""

    __tablename__ = "follows"
    # Set by SQLModel; declared so that type checkers see the table.
    __table__: ClassVar[Table]
    # One row per ordered pair; it also serves the lookups by follower, which lead
    # with ``follower_id`` (following list, counter, ``following_ids``).
    __table_args__ = (
        UniqueConstraint("follower_id", "followed_id"),
        CheckConstraint("follower_id <> followed_id", name="not_self"),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=text("uuidv7()"))
    )
    follower_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        )
    )
    # Index: the followers list and counter and the cascade on deleting a user look
    # up by ``followed_id`` alone.
    followed_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=text("now()")
        )
    )
