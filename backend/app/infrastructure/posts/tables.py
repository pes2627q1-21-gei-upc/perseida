import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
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


class PostRow(SQLModel, table=True):
    """Table ``posts``. Persistence model for community event posts."""

    __tablename__ = "posts"
    __table_args__ = (
        CheckConstraint(
            "moderation_status IN ('pending', 'approved', 'in_review', 'rejected')",
            name="moderation_status",
        ),
        CheckConstraint(
            "version >= 1",
            name="post_version_positive",
        ),
        CheckConstraint(
            "(pending_revision_text IS NULL) = (pending_revision_status IS NULL)",
            name="post_pending_revision_pair",
        ),
        CheckConstraint(
            "pending_revision_status IN ('pending', 'in_review', 'rejected')",
            name="post_pending_revision_status",
        ),
        CheckConstraint(
            "pending_revision_text IS NULL OR moderation_status = 'approved'",
            name="post_pending_revision_needs_approved",
        ),
        CheckConstraint(
            "length(pending_revision_text) BETWEEN 1 AND 1000",
            name="post_pending_revision_text_length",
        ),
        CheckConstraint(
            "length(text) >= 1 AND length(text) <= 1000",
            name="post_text_length",
        ),
        Index(
            "ix_posts_event_id_created_at_id",
            "event_id",
            sa_text("created_at DESC"),
            sa_text("id DESC"),
        ),
        Index(
            "ix_posts_created_at_id",
            sa_text("created_at DESC"),
            sa_text("id DESC"),
        ),
        # Idempotent create (TG-66): one client_id per author; NULLs never collide.
        # It also serves the lookup by (author, client_id).
        UniqueConstraint("user_id", "client_id"),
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
            # Not indexed alone: ix_posts_event_id_created_at_id starts with it.
        ),
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    text: str = Field(sa_column=Column(String(1000), nullable=False))
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
    edited_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=True),
    )
    # Time of the last write, compared by last-write-wins (TG-66). NOT NULL in the
    # table; optional here so a row can be built without it (the
    # mapper then uses COALESCE(edited_at, created_at), as the migration did).
    updated_at: datetime | None = Field(
        default=None,
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        ),
    )
    # Idempotency key the client sent on creating the post (TG-66).
    client_id: uuid.UUID | None = Field(
        default=None, sa_column=Column(Uuid(), nullable=True)
    )
    # Optional image (TG-96): path under the media root, e.g. posts/<uuid>.jpg.
    image_path: str | None = Field(
        default=None, sa_column=Column(String(255), nullable=True)
    )
    # Hidden by moderation when a report of it is reviewed (TG-740); nobody sees it.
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
    # Version of the text (grows with each edit) and the edit awaiting moderation.
    version: int = Field(
        sa_column=Column(Integer, nullable=False, server_default=sa_text("1")),
    )
    pending_revision_text: str | None = Field(
        default=None, sa_column=Column(String(1000), nullable=True)
    )
    pending_revision_status: str | None = Field(
        default=None, sa_column=Column(String(16), nullable=True)
    )


class PhotoVoteRow(SQLModel, table=True):
    """Table ``photo_votes``. The vote of each person for the best photo of an event
    (TG-67): one per (event, user); deleting the post, the event or the user deletes
    it."""

    __tablename__ = "photo_votes"

    event_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("astronomical_events.id", ondelete="CASCADE"),
            primary_key=True,
        )
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
            index=True,
        )
    )
    post_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("posts.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    voted_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )


class PostLikeRow(SQLModel, table=True):
    """Table ``post_likes``. Likes on community posts (TG-859): one per (post, user)."""

    __tablename__ = "post_likes"

    post_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("posts.id", ondelete="CASCADE"),
            primary_key=True,
        )
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
            index=True,
        )
    )
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )


class PostCommentRow(SQLModel, table=True):
    """Table ``post_comments``. Plain-text comments on community posts (TG-859)."""

    __tablename__ = "post_comments"
    __table_args__ = (
        CheckConstraint(
            "length(text) >= 1 AND length(text) <= 500",
            name="post_comment_text_length",
        ),
        Index(
            "ix_post_comments_post_id_created_at_id",
            "post_id",
            sa_text("created_at DESC"),
            sa_text("id DESC"),
        ),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=sa_text("uuidv7()"))
    )
    post_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("posts.id", ondelete="CASCADE"),
            nullable=False,
        )
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    text: str = Field(sa_column=Column(String(500), nullable=False))
    created_at: datetime = Field(
        sa_column=Column(
            DateTime(timezone=True), nullable=False, server_default=sa_text("now()")
        )
    )
