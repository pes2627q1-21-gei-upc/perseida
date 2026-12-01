"""Create the outing_participants table and add the authors to it (TG-668)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b7d3f1a9c205"
down_revision: str | None = "c3e7a1d94b62"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "outing_participants",
        sa.Column("outing_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "joined_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["outing_id"],
            ["outings.id"],
            name=op.f("fk_outing_participants_outing_id_outings"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_outing_participants_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "outing_id", "user_id", name=op.f("pk_outing_participants")
        ),
    )
    # The primary key serves the lookups by outing; this one, the cascade on
    # deleting a user.
    op.create_index(
        "ix_outing_participants_user_id", "outing_participants", ["user_id"]
    )
    # The author of every outing that already exists is its first participant.
    op.execute(
        "INSERT INTO outing_participants (outing_id, user_id, joined_at)"
        " SELECT id, author_id, created_at FROM outings"
    )


def downgrade() -> None:
    op.drop_index("ix_outing_participants_user_id", table_name="outing_participants")
    op.drop_table("outing_participants")
