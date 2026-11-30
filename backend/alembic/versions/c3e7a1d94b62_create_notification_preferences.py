"""Create the notification_preferences table (TG-74)."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c3e7a1d94b62"
down_revision: str | None = "5b8d2f6e9a14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "notification_preferences",
        sa.Column("id", sa.Uuid(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("categories", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("lead_times", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("latitude", sa.Double(), nullable=True),
        sa.Column("longitude", sa.Double(), nullable=True),
        sa.Column("radius_km", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "categories <@ ARRAY['lunar', 'solar', 'meteor_shower', 'launch']",
            name=op.f("ck_notification_preferences_categories_allowed"),
        ),
        sa.CheckConstraint(
            "lead_times <@ ARRAY['1h', '1d', '7d']",
            name=op.f("ck_notification_preferences_lead_times_allowed"),
        ),
        sa.CheckConstraint(
            "(latitude IS NULL) = (longitude IS NULL) "
            "AND (latitude IS NULL) = (radius_km IS NULL)",
            name=op.f("ck_notification_preferences_location_complete"),
        ),
        sa.CheckConstraint(
            "latitude BETWEEN -90 AND 90",
            name=op.f("ck_notification_preferences_latitude_range"),
        ),
        sa.CheckConstraint(
            "longitude BETWEEN -180 AND 180",
            name=op.f("ck_notification_preferences_longitude_range"),
        ),
        sa.CheckConstraint(
            "radius_km BETWEEN 1 AND 20000",
            name=op.f("ck_notification_preferences_radius_km_range"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_notification_preferences_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_notification_preferences")),
        sa.UniqueConstraint(
            "user_id", name=op.f("uq_notification_preferences_user_id")
        ),
    )


def downgrade() -> None:
    op.drop_table("notification_preferences")
