"""When the notice of the picture of the day is sent, and to whom (TG-878)."""

import uuid
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict

from app.domain.shared.language import Language

# The hours are those of the people who receive it.
TIME_ZONE = ZoneInfo("Europe/Madrid")
FROM = time(10)
# Sent late (server down, NASA late) but never at night.
UNTIL = time(22)


class Recipient(BaseModel):
    model_config = ConfigDict(frozen=True)

    user_id: uuid.UUID
    language: Language


def daily_image_day(now: datetime) -> date | None:
    """The day whose picture can be announced at ``now``, or None outside the
    hours."""
    local = now.astimezone(TIME_ZONE)
    return local.date() if FROM <= local.time() < UNTIL else None
