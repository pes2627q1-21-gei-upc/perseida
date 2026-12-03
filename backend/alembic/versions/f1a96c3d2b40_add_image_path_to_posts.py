"""Add the optional image of a post (TG-96)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f1a96c3d2b40"
down_revision: str | None = "e5a2c8f1b7d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("posts", sa.Column("image_path", sa.String(255), nullable=True))


def downgrade() -> None:
    # The files stay on the media volume; only the link from the post is lost.
    op.drop_column("posts", "image_path")
