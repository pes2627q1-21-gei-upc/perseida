"""Add user_activities: what each user did on what, once per subject (TG-862).

An event exported or a fita shared counts once per subject for the achievements.
Deleting the user deletes its rows.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e4b7c2d9f150"
down_revision: str | None = "a7e3c9b5d214"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_activities",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("activity", sa.String(), nullable=False),
        sa.Column("subject_id", sa.Uuid(), nullable=False),
        sa.Column(
            "done_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_user_activities_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "user_id", "activity", "subject_id", name=op.f("pk_user_activities")
        ),
    )


def downgrade() -> None:
    op.drop_table("user_activities")
