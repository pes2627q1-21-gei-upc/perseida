"""add daily_image_notices, the days whose picture was announced (TG-878)

Revision ID: d9a1c3e5f7b2
Revises: c2d8f4a7b910
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d9a1c3e5f7b2"
down_revision: str | Sequence[str] | None = "c2d8f4a7b910"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "daily_image_notices",
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("day", name=op.f("pk_daily_image_notices")),
    )


def downgrade() -> None:
    op.drop_table("daily_image_notices")
