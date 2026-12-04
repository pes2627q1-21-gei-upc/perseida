import uuid
from datetime import datetime

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    Uuid,
)
from sqlmodel import Field, SQLModel


class MinigameChallengeRow(SQLModel, table=True):
    """Table ``minigame_challenges``: a challenge and its round (TG-97)."""

    __tablename__ = "minigame_challenges"
    __table_args__ = (
        CheckConstraint("challenger_id <> opponent_id", name="not_self"),
        CheckConstraint("cardinality(question_ids) = 10", name="round_size"),
        Index("ix_minigame_challenges_challenger_id", "challenger_id"),
        Index("ix_minigame_challenges_opponent_id", "opponent_id"),
    )

    id: uuid.UUID = Field(sa_column=Column(Uuid(), primary_key=True))
    challenger_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        )
    )
    opponent_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        )
    )
    # Ids of the questions of ``questions.json``, in the order of the round.
    question_ids: list[uuid.UUID] = Field(
        sa_column=Column(ARRAY(Uuid()), nullable=False)
    )
    created_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )


class MinigamePlayRow(SQLModel, table=True):
    """Table ``minigame_plays``: at most one play per player and challenge.

    The row is created when the round is given (``started_at``) and completed
    when the answers arrive (``finished_at``, ``answers``, ``score``).
    """

    __tablename__ = "minigame_plays"
    __table_args__ = (
        CheckConstraint("score BETWEEN 0 AND 10", name="score"),
        CheckConstraint(
            "(finished_at IS NULL) = (score IS NULL)"
            " AND (finished_at IS NULL) = (answers IS NULL)",
            name="finished",
        ),
        Index("ix_minigame_plays_user_id", "user_id"),
    )

    challenge_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("minigame_challenges.id", ondelete="CASCADE"),
            primary_key=True,
        )
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
        )
    )
    started_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False)
    )
    untimed: bool = Field(sa_column=Column(Boolean(), nullable=False))
    # The chosen option of each question (NULL for an unanswered one).
    answers: list[int | None] | None = Field(
        default=None, sa_column=Column(ARRAY(SmallInteger()), nullable=True)
    )
    score: int | None = Field(
        default=None, sa_column=Column(SmallInteger(), nullable=True)
    )
    timed_out: bool = Field(sa_column=Column(Boolean(), nullable=False))
    record_beaten: bool = Field(sa_column=Column(Boolean(), nullable=False))
    finished_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
