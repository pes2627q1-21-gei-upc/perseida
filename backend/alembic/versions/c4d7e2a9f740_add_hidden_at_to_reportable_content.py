"""Add hidden_at to the reportable contents (TG-740)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c4d7e2a9f740"
down_revision: str | None = "e5a2c8f1b7d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Set when a report of the content is reviewed; NULL while it is visible.
TABLES = ("chat_messages", "direct_messages", "outings", "posts")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(
            table, sa.Column("hidden_at", sa.DateTime(timezone=True), nullable=True)
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_column(table, "hidden_at")
