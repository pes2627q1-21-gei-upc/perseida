import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    Double,
    ForeignKey,
    Integer,
    Table,
    Text,
    UniqueConstraint,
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


class EventNotificationDeliveryRow(SQLModel, table=True):
    """Table ``event_notification_deliveries`` (TG-75): one row per user, event and
    lead time handled (sent, skipped or failed). The domain type is
    ``DeliveryStatus``; deleting the user or the event deletes it."""

    __tablename__ = "event_notification_deliveries"
    # Set by SQLModel; declared so that type checkers see the table.
    __table__: ClassVar[Table]
    # The UNIQUE makes the claim atomic and serves the lookups by user.
    __table_args__ = (
        UniqueConstraint("user_id", "event_id", "lead_time"),
        CheckConstraint("lead_time IN ('1h', '1d', '7d')", name="lead_time"),
        CheckConstraint("status IN ('sent', 'skipped', 'failed')", name="status"),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=text("uuidv7()"))
    )
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        )
    )
    # Index: ``recorded`` and the cascade on deleting an event look up by event.
    event_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("astronomical_events.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    lead_time: str = Field(sa_column=Column(Text(), nullable=False))
    status: str = Field(sa_column=Column(Text(), nullable=False))
    created_at: datetime = Field(sa_column=_timestamptz_now())
