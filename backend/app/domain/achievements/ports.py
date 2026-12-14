import uuid
from datetime import datetime
from typing import Protocol

from app.domain.achievements.models import (
    Achievement,
    AchievementKind,
    UserAchievement,
)


class AchievementRepository(Protocol):
    async def list_catalog(self) -> list[Achievement]:
        """Return every achievement of the catalog."""
        ...

    async def list_unlocked_ids(self, user_id: uuid.UUID) -> set[uuid.UUID]:
        """Return the ids of the achievements the user has unlocked."""
        ...

    async def list_unlocked_at(self, user_id: uuid.UUID) -> dict[uuid.UUID, datetime]:
        """Return achievement id -> UTC unlock time for what the user unlocked."""
        ...

    async def unlock(
        self, user_id: uuid.UUID, achievement_ids: set[uuid.UUID]
    ) -> list[UserAchievement]:
        """Unlock achievements for a user, atomically and idempotently.

        Return only the ones unlocked by this call: those already unlocked
        (even by a concurrent call) are skipped, so none is reported twice.
        """
        ...


class ActivityTotals(Protocol):
    """The user's total of each counted activity (TG-862): quizzes, subscriptions,
    messages sent and the minigame. The streak and the follows have their own
    readers."""

    async def of(self, user_id: uuid.UUID) -> dict[AchievementKind, int]:
        """Return the totals of ``user_id``; an activity it never did counts 0."""
        ...


class ActivityJournal(Protocol):
    """What each user did on what (TG-862): an event exported, a fita shared.

    Counted once per subject: doing it again on the same one adds nothing.
    """

    async def add(
        self, user_id: uuid.UUID, activity: AchievementKind, subject_id: uuid.UUID
    ) -> None:
        """Write it down, once per (user, activity, subject)."""
        ...
