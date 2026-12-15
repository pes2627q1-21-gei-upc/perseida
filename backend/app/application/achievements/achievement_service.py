import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime

from app.domain.achievements.models import (
    Achievement,
    AchievementCategory,
    AchievementKind,
    UserAchievement,
)
from app.domain.achievements.ports import (
    AchievementRepository,
    ActivityJournal,
    ActivityTotals,
)
from app.domain.achievements.rules import progress, unlockable
from app.domain.follows.models import FollowCounts

StreakDays = Callable[[uuid.UUID], Awaitable[int]]
FollowCountsReader = Callable[[uuid.UUID], Awaitable[FollowCounts]]
_FOLLOW_KINDS = {AchievementKind.FOLLOWERS, AchievementKind.FOLLOWING}


@dataclass(frozen=True)
class AchievementProgress:
    """One catalog achievement as seen by a user: ``current`` of ``goal``."""

    achievement: Achievement
    current: int
    goal: int
    unlocked: bool
    unlocked_at: datetime | None = None


class AchievementService:
    def __init__(
        self,
        achievements: AchievementRepository,
        streak_days: StreakDays,
        follow_counts: FollowCountsReader | None = None,
        *,
        totals: ActivityTotals | None = None,
        journal: ActivityJournal | None = None,
    ) -> None:
        self._achievements = achievements
        self._streak_days = streak_days
        self._follow_counts = follow_counts
        self._totals = totals
        self._journal = journal

    async def record_activity(
        self, user_id: uuid.UUID, activity: str, value: int
    ) -> list[UserAchievement]:
        """Unlock the achievements the user reaches by doing ``activity``.

        ``value`` is the user's total for that activity (e.g. 7 streak days).
        Returns only the achievements unlocked by this call; an unknown
        activity unlocks nothing.
        """
        try:
            kind = AchievementKind(activity)
        except ValueError:
            return []
        catalog = await self._achievements.list_catalog()
        unlocked_ids = await self._achievements.list_unlocked_ids(user_id)
        reached = unlockable(catalog, kind, value, unlocked_ids)
        if not reached:
            return []
        return await self._achievements.unlock(
            user_id, {achievement.id for achievement in reached}
        )

    async def record(self, user_id: uuid.UUID, activity: str, value: int) -> None:
        """``ActivityLog`` entry point: unlock what the activity reaches."""
        await self.record_activity(user_id, activity, value)

    async def done(
        self, user_id: uuid.UUID, activity: str, subject_id: uuid.UUID | None = None
    ) -> None:
        """``ActivityTracker`` entry point (TG-862): unlock what the user's total of
        ``activity`` reaches. An activity without a total unlocks nothing; one done
        on a subject is written down first, once per subject."""
        if self._totals is None:
            return
        try:
            kind = AchievementKind(activity)
        except ValueError:
            return
        if subject_id is not None and self._journal is not None:
            await self._journal.add(user_id, kind, subject_id)
        total = (await self._totals.of(user_id)).get(kind)
        if total is not None:
            await self.record_activity(user_id, kind, total)

    async def shared(self, user_id: uuid.UUID, code: str) -> None:
        """The user shared the fita ``code`` (TG-862). Only one the user has unlocked
        counts, once each; an unknown or locked one counts for nothing."""
        catalog = await self._achievements.list_catalog()
        achievement = next((a for a in catalog if a.code == code), None)
        if achievement is None:
            return
        if achievement.id not in await self._achievements.list_unlocked_ids(user_id):
            return
        await self.done(user_id, AchievementKind.ACHIEVEMENT_SHARED, achievement.id)

    async def list_progress(self, user_id: uuid.UUID) -> list[AchievementProgress]:
        """Return every catalog achievement with the user's progress on it.

        Ordered by category (``AchievementCategory`` order), then ``position``.
        """
        catalog = await self._achievements.list_catalog()
        unlocked_at = await self._achievements.list_unlocked_at(user_id)
        streak = await self._streak_days(user_id)
        counts = await self._read_follow_counts(user_id, catalog)
        # The other activities count from their totals (TG-862).
        totals: dict[AchievementKind, int] = (
            {} if self._totals is None else await self._totals.of(user_id)
        )

        def value_of(achievement: Achievement) -> int:
            return {
                AchievementKind.STREAK_DAYS: streak,
                AchievementKind.FOLLOWERS: counts.followers,
                AchievementKind.FOLLOWING: counts.following,
            }.get(achievement.kind, totals.get(achievement.kind, 0))

        # TG-930: a goal the totals already reach but that was never written down
        # (the user got there before TG-862, or the notice failed) is awarded now, so
        # it is not left locked at full progress. Idempotent: only what is still
        # locked is requested.
        reached = {
            achievement.id
            for achievement in catalog
            if achievement.id not in unlocked_at
            and value_of(achievement) >= achievement.threshold
        }
        if reached:
            await self._achievements.unlock(user_id, reached)
            unlocked_at = await self._achievements.list_unlocked_at(user_id)
        items: list[AchievementProgress] = []
        category_order = list(AchievementCategory)
        for achievement in sorted(
            catalog, key=lambda a: (category_order.index(a.category), a.position)
        ):
            unlocked = achievement.id in unlocked_at
            current, goal = progress(
                achievement, value_of(achievement), unlocked=unlocked
            )
            items.append(
                AchievementProgress(
                    achievement,
                    current,
                    goal,
                    unlocked,
                    unlocked_at.get(achievement.id),
                )
            )
        return items

    async def _read_follow_counts(
        self, user_id: uuid.UUID, catalog: list[Achievement]
    ) -> FollowCounts:
        """Read the counters once, and only if a follow achievement needs them."""
        if self._follow_counts is None or not any(
            achievement.kind in _FOLLOW_KINDS for achievement in catalog
        ):
            return FollowCounts(followers=0, following=0)
        return await self._follow_counts(user_id)
