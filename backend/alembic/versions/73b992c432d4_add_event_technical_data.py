"""Add astronomical_events.technical_data (TG-55).

Technical data of an event (rocket and mission of a launch, ...) as one JSONB
object. Nullable without default: the events stored before this migration, and
the ones whose source gives no data, keep NULL. The downgrade drops the column
and the data in it, which the sources return on their next fetch.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "73b992c432d4"
down_revision: str | None = "e5a2c8f1b7d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "astronomical_events",
        sa.Column("technical_data", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("astronomical_events", "technical_data")
