"""In-memory ports of the notice of the picture of the day (TG-878)."""

import uuid
from datetime import date

from app.domain.notifications.daily_image import Recipient


class FakeDailyImageSource:
    def __init__(self, day: date) -> None:
        self.day = day
        self.error: Exception | None = None
        self.calls = 0

    async def latest_date(self) -> date:
        self.calls += 1
        if self.error is not None:
            raise self.error
        return self.day


class FakeDailyImageAudience:
    def __init__(self, *recipients: Recipient) -> None:
        self.people = list(recipients)
        self.error: Exception | None = None

    async def recipients(self) -> list[Recipient]:
        if self.error is not None:
            raise self.error
        return self.people


class FakeDailyImageLog:
    def __init__(self) -> None:
        self.days: set[date] = set()

    async def was_sent(self, day: date) -> bool:
        return day in self.days

    async def claim(self, day: date) -> bool:
        if day in self.days:
            return False
        self.days.add(day)
        return True


class FailingFor:
    """Push service that fails for one user and records the rest."""

    def __init__(self, user_id: uuid.UUID) -> None:
        self.user_id = user_id
        self.sent: list[uuid.UUID] = []

    async def send_to_user(self, user_id: uuid.UUID, notification: object) -> int:
        if user_id == self.user_id:
            raise RuntimeError("FCM down")
        self.sent.append(user_id)
        return 1
