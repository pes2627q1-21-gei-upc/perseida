import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Double,
    ForeignKey,
    Integer,
    Text,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlmodel import Field, SQLModel


def _timestamptz_now() -> Column[datetime]:
    return Column(DateTime(timezone=True), nullable=False, server_default=text("now()"))


class NotificationPreferenceRow(SQLModel, table=True):
    """Table ``notification_preferences`` (TG-74), one row per user. The domain
    entity is ``NotificationPreference``.

    No spatial index: the radius belongs to each row, so a proximity search
    measures the distance of every preference with the category.
    """

    __tablename__ = "notification_preferences"
    __table_args__ = (
        CheckConstraint(
            "categories <@ ARRAY['lunar', 'solar', 'meteor_shower', 'launch']",
            name="categories_allowed",
        ),
        CheckConstraint(
            "lead_times <@ ARRAY['1h', '1d', '7d']", name="lead_times_allowed"
        ),
        CheckConstraint(
            "(latitude IS NULL) = (longitude IS NULL) "
            "AND (latitude IS NULL) = (radius_km IS NULL)",
            name="location_complete",
        ),
        CheckConstraint("latitude BETWEEN -90 AND 90", name="latitude_range"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="longitude_range"),
        CheckConstraint("radius_km BETWEEN 1 AND 20000", name="radius_km_range"),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=text("uuidv7()"))
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        )
    )
    categories: list[str] = Field(sa_column=Column(ARRAY(Text()), nullable=False))
    lead_times: list[str] = Field(sa_column=Column(ARRAY(Text()), nullable=False))
    latitude: float | None = Field(
        default=None, sa_column=Column(Double(), nullable=True)
    )
    longitude: float | None = Field(
        default=None, sa_column=Column(Double(), nullable=True)
    )
    radius_km: int | None = Field(
        default=None, sa_column=Column(Integer(), nullable=True)
    )
    created_at: datetime | None = Field(default=None, sa_column=_timestamptz_now())
    updated_at: datetime | None = Field(default=None, sa_column=_timestamptz_now())
