"""Create the event_stories table of the 24-hour stories (TG-68, TG-837)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d3d845ee2cb0"
down_revision: str | None = "a4d81c6e7f20"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "event_stories",
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("image_path", sa.String(length=255), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'in_review')",
            name=op.f("ck_event_stories_status"),
        ),
        sa.ForeignKeyConstraint(
            ["event_id"],
            ["astronomical_events.id"],
            name=op.f("fk_event_stories_event_id_astronomical_events"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_event_stories_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_event_stories")),
    )
    op.create_index(
        "ix_event_stories_event_id_expires_at",
        "event_stories",
        ["event_id", "expires_at"],
    )
    op.create_index(
        op.f("ix_event_stories_user_id"),
        "event_stories",
        ["user_id"],
    )


def downgrade() -> None:
    # The image files stay on the media volume; only their rows are lost.
    op.drop_index(op.f("ix_event_stories_user_id"), table_name="event_stories")
    op.drop_index("ix_event_stories_event_id_expires_at", table_name="event_stories")
    op.drop_table("event_stories")
