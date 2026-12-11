"""Add an index on event_stories.expires_at for the purge (TG-68, review of #276)."""

from collections.abc import Sequence

from alembic import op

revision: str = "a7c41e9b3d52"
down_revision: str | None = "d3d845ee2cb0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The purge filters by expires_at without an event, so the composite
    # (event_id, expires_at) index cannot serve it.
    op.create_index("ix_event_stories_expires_at", "event_stories", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_event_stories_expires_at", table_name="event_stories")
