import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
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
    # The UNIQUE (one row per ordered pair) also serves the lookups of a pair and the
    # counters. The two indexes are the keyset order of each list: owner, newest
    # first, then id, so a page is an index range scan with no sort (and they serve
    # the FK cascades on each side, which lead with the user).
    __table_args__ = (
        UniqueConstraint("follower_id", "followed_id"),
        CheckConstraint("follower_id <> followed_id", name="not_self"),
        Index(
            "ix_follows_followed_id_created_at_id",
            "followed_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
        Index(
            "ix_follows_follower_id_created_at_id",
            "follower_id",
            text("created_at DESC"),
            text("id DESC"),
        ),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=text("uuidv7()"))
    )
    follower_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        )
    )
    followed_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        )
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=text("now()")
        )
    )
