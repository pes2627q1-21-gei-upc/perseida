"""Create the follows table (TG-62)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7d2f4c8b913"
down_revision: str | None = "f3c6a9d2e481"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "follows",
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("follower_id", sa.Uuid(), nullable=False),
        sa.Column("followed_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "follower_id <> followed_id", name=op.f("ck_follows_not_self")
        ),
        sa.ForeignKeyConstraint(
            ["follower_id"],
            ["users.id"],
            name=op.f("fk_follows_follower_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["followed_id"],
            ["users.id"],
            name=op.f("fk_follows_followed_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_follows")),
        sa.UniqueConstraint(
            "follower_id", "followed_id", name=op.f("uq_follows_follower_id")
        ),
    )
    # Keyset order of each list (owner, newest first, id): a page is an index range
    # scan without a sort. The UNIQUE above covers the lookups of a pair.
    op.create_index(
        "ix_follows_followed_id_created_at_id",
        "follows",
        ["followed_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )
    op.create_index(
        "ix_follows_follower_id_created_at_id",
        "follows",
        ["follower_id", sa.text("created_at DESC"), sa.text("id DESC")],
    )


def downgrade() -> None:
    op.drop_index("ix_follows_follower_id_created_at_id", table_name="follows")
    op.drop_index("ix_follows_followed_id_created_at_id", table_name="follows")
    op.drop_table("follows")
