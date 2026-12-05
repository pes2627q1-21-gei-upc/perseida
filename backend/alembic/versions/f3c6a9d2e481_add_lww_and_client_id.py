"""Add posts.updated_at and the client_id of posts and outings (TG-66).

``posts.updated_at`` is the time last-write-wins compares; the stored posts get
their last write, ``COALESCE(edited_at, created_at)``. ``client_id`` is the
optional idempotency key of a create: one per author (NULLs never collide).
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f3c6a9d2e481"
down_revision: str | None = "e5a2c8f1b7d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Nullable first so the stored posts can be filled, then NOT NULL.
    op.add_column(
        "posts",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
    )
    op.execute("UPDATE posts SET updated_at = COALESCE(edited_at, created_at)")
    op.alter_column("posts", "updated_at", nullable=False)

    op.add_column("posts", sa.Column("client_id", sa.Uuid(), nullable=True))
    op.create_unique_constraint(
        op.f("uq_posts_user_id"), "posts", ["user_id", "client_id"]
    )
    op.add_column("outings", sa.Column("client_id", sa.Uuid(), nullable=True))
    op.create_unique_constraint(
        op.f("uq_outings_author_id"), "outings", ["author_id", "client_id"]
    )


def downgrade() -> None:
    op.drop_constraint(op.f("uq_outings_author_id"), "outings", type_="unique")
    op.drop_column("outings", "client_id")
    op.drop_constraint(op.f("uq_posts_user_id"), "posts", type_="unique")
    op.drop_column("posts", "client_id")
    op.drop_column("posts", "updated_at")
