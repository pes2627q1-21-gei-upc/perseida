"""Create the minigame tables: minigame_challenges and minigame_plays (TG-97).

The questions are not in the database: they are versioned in
``app/infrastructure/minigame/questions.json`` and the challenges keep their ids.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c4e8b1f6a297"
down_revision: str | None = "e5a2c8f1b7d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "minigame_challenges",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("challenger_id", sa.Uuid(), nullable=False),
        sa.Column("opponent_id", sa.Uuid(), nullable=False),
        sa.Column("question_ids", sa.ARRAY(sa.Uuid()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "challenger_id <> opponent_id", name=op.f("ck_minigame_challenges_not_self")
        ),
        sa.CheckConstraint(
            "cardinality(question_ids) = 10",
            name=op.f("ck_minigame_challenges_round_size"),
        ),
        sa.ForeignKeyConstraint(
            ["challenger_id"],
            ["users.id"],
            name=op.f("fk_minigame_challenges_challenger_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["opponent_id"],
            ["users.id"],
            name=op.f("fk_minigame_challenges_opponent_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_minigame_challenges")),
    )
    # Challenges sent (achievements) and the users of a challenge (user deletion).
    op.create_index(
        "ix_minigame_challenges_challenger_id",
        "minigame_challenges",
        ["challenger_id"],
        unique=False,
    )
    op.create_index(
        "ix_minigame_challenges_opponent_id",
        "minigame_challenges",
        ["opponent_id"],
        unique=False,
    )
    op.create_table(
        "minigame_plays",
        sa.Column("challenge_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("untimed", sa.Boolean(), nullable=False),
        sa.Column("answers", sa.ARRAY(sa.SmallInteger()), nullable=True),
        sa.Column("score", sa.SmallInteger(), nullable=True),
        sa.Column("timed_out", sa.Boolean(), nullable=False),
        sa.Column("record_beaten", sa.Boolean(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "score BETWEEN 0 AND 10", name=op.f("ck_minigame_plays_score")
        ),
        sa.CheckConstraint(
            "(finished_at IS NULL) = (score IS NULL)"
            " AND (finished_at IS NULL) = (answers IS NULL)",
            name=op.f("ck_minigame_plays_finished"),
        ),
        sa.ForeignKeyConstraint(
            ["challenge_id"],
            ["minigame_challenges.id"],
            name=op.f("fk_minigame_plays_challenge_id_minigame_challenges"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_minigame_plays_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "challenge_id", "user_id", name=op.f("pk_minigame_plays")
        ),
    )
    # The totals of a user (played, won, record): its plays.
    op.create_index(
        "ix_minigame_plays_user_id", "minigame_plays", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_minigame_plays_user_id", table_name="minigame_plays")
    op.drop_table("minigame_plays")
    op.drop_index(
        "ix_minigame_challenges_opponent_id", table_name="minigame_challenges"
    )
    op.drop_index(
        "ix_minigame_challenges_challenger_id", table_name="minigame_challenges"
    )
    op.drop_table("minigame_challenges")
