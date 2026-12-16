"""Add photo_votes, the vote for the best photo of each event (TG-67).

One vote per (event, user); deleting the post, the event or the user deletes it.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7e3c9b5d214"
down_revision: str | None = "d8f2a6c3e914"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "photo_votes",
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("post_id", sa.Uuid(), nullable=False),
        sa.Column(
            "voted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["event_id"],
            ["astronomical_events.id"],
            name=op.f("fk_photo_votes_event_id_astronomical_events"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["posts.id"],
            name=op.f("fk_photo_votes_post_id_posts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_photo_votes_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("event_id", "user_id", name=op.f("pk_photo_votes")),
    )
    op.create_index(
        op.f("ix_photo_votes_post_id"), "photo_votes", ["post_id"], unique=False
    )
    op.create_index(
        op.f("ix_photo_votes_user_id"), "photo_votes", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_photo_votes_user_id"), table_name="photo_votes")
    op.drop_index(op.f("ix_photo_votes_post_id"), table_name="photo_votes")
    op.drop_table("photo_votes")
