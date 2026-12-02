"""Create the event_notification_deliveries table (TG-75)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e5a2c8f1b7d3"
down_revision: str | None = "c9a4e7d1b538"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "event_notification_deliveries",
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("lead_time", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "lead_time IN ('1h', '1d', '7d')",
            name=op.f("ck_event_notification_deliveries_lead_time"),
        ),
        sa.CheckConstraint(
            "status IN ('sent', 'skipped', 'failed')",
            name=op.f("ck_event_notification_deliveries_status"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_event_notification_deliveries_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["event_id"],
            ["astronomical_events.id"],
            name=op.f("fk_event_notification_deliveries_event_id_astronomical_events"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_event_notification_deliveries")),
        sa.UniqueConstraint(
            "user_id",
            "event_id",
            "lead_time",
            name=op.f("uq_event_notification_deliveries_user_id"),
        ),
    )
    # The UNIQUE covers the lookups by user; this one, the log of an event
    # (``recorded``) and the cascade on deleting an event.
    op.create_index(
        op.f("ix_event_notification_deliveries_event_id"),
        "event_notification_deliveries",
        ["event_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_event_notification_deliveries_event_id"),
        table_name="event_notification_deliveries",
    )
    op.drop_table("event_notification_deliveries")
