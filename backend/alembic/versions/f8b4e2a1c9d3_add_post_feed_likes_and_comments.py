"""make posts.event_id nullable and add post_likes and post_comments (TG-859)

Revision ID: f8b4e2a1c9d3
Revises: d9a1c3e5f7b2
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f8b4e2a1c9d3"
down_revision: str | Sequence[str] | None = "d9a1c3e5f7b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("posts", "event_id", existing_type=sa.Uuid(), nullable=True)
    op.create_index(
        "ix_posts_created_at_id",
        "posts",
        [sa.text("created_at DESC"), sa.text("id DESC")],
        unique=False,
    )
    op.create_table(
        "post_likes",
        sa.Column("post_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["posts.id"],
            name=op.f("fk_post_likes_post_id_posts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_post_likes_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("post_id", "user_id", name=op.f("pk_post_likes")),
    )
    op.create_index(
        op.f("ix_post_likes_user_id"),
        "post_likes",
        ["user_id"],
        unique=False,
    )
    op.create_table(
        "post_comments",
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("post_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("text", sa.String(length=500), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "length(text) >= 1 AND length(text) <= 500",
            name=op.f("ck_post_comments_post_comment_text_length"),
        ),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["posts.id"],
            name=op.f("fk_post_comments_post_id_posts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_post_comments_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_post_comments")),
    )
    op.create_index(
        op.f("ix_post_comments_user_id"),
        "post_comments",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_post_comments_post_id_created_at_id",
        "post_comments",
        ["post_id", sa.text("created_at DESC"), sa.text("id DESC")],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_post_comments_post_id_created_at_id", table_name="post_comments")
    op.drop_index(op.f("ix_post_comments_user_id"), table_name="post_comments")
    op.drop_table("post_comments")
    op.drop_index(op.f("ix_post_likes_user_id"), table_name="post_likes")
    op.drop_table("post_likes")
    op.drop_index("ix_posts_created_at_id", table_name="posts")
    op.execute(sa.text("DELETE FROM posts WHERE event_id IS NULL"))
    op.alter_column("posts", "event_id", existing_type=sa.Uuid(), nullable=False)
