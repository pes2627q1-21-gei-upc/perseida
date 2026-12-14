"""notification switches instead of the location (TG-875)

The locations saved in the preferences are deleted: the downgrade brings the
columns back empty.

Revision ID: c2d8f4a7b910
Revises: a7e3c9b5d214
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c2d8f4a7b910"
down_revision: str | Sequence[str] | None = "a7e3c9b5d214"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "notification_preferences"
SWITCHES = ("new_followers", "photo_votes", "daily_image", "direct_messages")
LOCATION_CHECKS = {
    "location_complete": "(latitude IS NULL) = (longitude IS NULL) "
    "AND (latitude IS NULL) = (radius_km IS NULL)",
    "latitude_range": "latitude BETWEEN -90 AND 90",
    "longitude_range": "longitude BETWEEN -180 AND 180",
    "radius_km_range": "radius_km BETWEEN 1 AND 20000",
}


def upgrade() -> None:
    for name in SWITCHES:
        op.add_column(
            TABLE,
            sa.Column(
                name, sa.Boolean(), server_default=sa.text("true"), nullable=False
            ),
        )
    # Dropping the columns drops their checks too.
    for name in ("latitude", "longitude", "radius_km"):
        op.drop_column(TABLE, name)


def downgrade() -> None:
    op.add_column(TABLE, sa.Column("latitude", sa.Double(), nullable=True))
    op.add_column(TABLE, sa.Column("longitude", sa.Double(), nullable=True))
    op.add_column(TABLE, sa.Column("radius_km", sa.Integer(), nullable=True))
    for name, condition in LOCATION_CHECKS.items():
        op.create_check_constraint(op.f(f"ck_{TABLE}_{name}"), TABLE, condition)
    for name in SWITCHES:
        op.drop_column(TABLE, name)
