import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Table,
    Text,
    Uuid,
    text,
)
from sqlmodel import Field, SQLModel


def _timestamptz_now() -> Column[datetime]:
    return Column(DateTime(timezone=True), nullable=False, server_default=text("now()"))


class DeviceRegistrationRow(SQLModel, table=True):
    """Table ``device_registrations`` (TG-73). The domain entity is
    ``DeviceRegistration``; deleting the user deletes their devices."""

    __tablename__ = "device_registrations"
    # Set by SQLModel; declared so that type checkers see the table.
    __table__: ClassVar[Table]
    # Closed values as text + named CHECK (ADR-0023).
    __table_args__ = (
        CheckConstraint("platform IN ('android', 'ios')", name="platform"),
    )

    id: uuid.UUID = Field(
        sa_column=Column(Uuid(), primary_key=True, server_default=text("uuidv7()"))
    )
    # Index: ``tokens_of`` and the cascade on deleting a user look up by user.
    user_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid(),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    # UNIQUE (it also indexes the upsert, ``unregister`` and ``purge``): one row
    # per device token.
    token: str = Field(sa_column=Column(Text(), nullable=False, unique=True))
    platform: str = Field(sa_column=Column(Text(), nullable=False))
    created_at: datetime = Field(sa_column=_timestamptz_now())
    updated_at: datetime = Field(sa_column=_timestamptz_now())
