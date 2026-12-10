"""Add the image path of the reported content to content_reports (TG-741)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a4d81c6e7f20"
down_revision: str | None = "a7d2f4c8b913"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "content_reports",
        sa.Column("content_image_path", sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("content_reports", "content_image_path")
