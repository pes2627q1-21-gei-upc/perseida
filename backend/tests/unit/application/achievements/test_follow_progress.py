"""AchievementService.list_progress for the follow kinds (TG-62, criterion 5).

The current value of ``followers`` and ``following`` comes from an injected reader
of counters (like ``streak_days``), so the progress is real (37 of 100).
"""

import uuid

from app.application.achievements.achievement_service import AchievementService
from app.domain.achievements.models import (
    Achievement,
    AchievementCategory,
    AchievementKind,
)
from app.domain.follows.models import FollowCounts
from tests.fakes.achievements import FakeAchievementRepository

USER_ID = uuid.uuid4()


def _achievement(kind: AchievementKind, threshold: int, position: int) -> Achievement:
    return Achievement(
        id=uuid.uuid4(),
        code=f"{kind.value}_{threshold}",
        name=f"{kind.value} {threshold}",
        description="d",
        kind=kind,
        threshold=threshold,
        category=AchievementCategory.SOCIAL,
        position=position,
    )


FOLLOWERS_100 = _achievement(AchievementKind.FOLLOWERS, 100, 1)
FOLLOWING_10 = _achievement(AchievementKind.FOLLOWING, 10, 2)
STREAK_7 = _achievement(AchievementKind.STREAK_DAYS, 7, 3)


class _Counts:
    """Stand-in for the reader of the counters of a user."""

    def __init__(self, followers: int = 0, following: int = 0) -> None:
        self.counts = FollowCounts(followers=followers, following=following)
        self.calls: list[uuid.UUID] = []

    async def __call__(self, user_id: uuid.UUID) -> FollowCounts:
        self.calls.append(user_id)
        return self.counts


async def _streak(_: uuid.UUID) -> int:
    return 5


def _service(repo: FakeAchievementRepository, counts: _Counts) -> AchievementService:
    return AchievementService(repo, _streak, follow_counts=counts)


async def test_tg62_c5_the_followers_progress_is_the_real_count() -> None:
    repo = FakeAchievementRepository(FOLLOWERS_100)

    [item] = await _service(repo, _Counts(followers=37)).list_progress(USER_ID)

    assert (item.current, item.goal, item.unlocked) == (37, 100, False)


async def test_tg62_c5_the_following_progress_is_the_real_count() -> None:
    repo = FakeAchievementRepository(FOLLOWING_10)

    [item] = await _service(repo, _Counts(followers=99, following=4)).list_progress(
        USER_ID
    )

    assert (item.current, item.goal) == (4, 10)


async def test_tg62_c5_each_kind_reads_its_own_counter() -> None:
    repo = FakeAchievementRepository(FOLLOWERS_100, FOLLOWING_10, STREAK_7)

    items = await _service(repo, _Counts(followers=37, following=4)).list_progress(
        USER_ID
    )

    assert {i.achievement.kind: i.current for i in items} == {
        AchievementKind.FOLLOWERS: 37,
        AchievementKind.FOLLOWING: 4,
        AchievementKind.STREAK_DAYS: 5,
    }


async def test_tg62_c5_the_counter_of_the_requested_user_is_read_once() -> None:
    repo = FakeAchievementRepository(FOLLOWERS_100, FOLLOWING_10)
    counts = _Counts(followers=1, following=1)

    await _service(repo, counts).list_progress(USER_ID)

    assert counts.calls == [USER_ID]


async def test_tg62_c5_the_progress_never_exceeds_the_goal() -> None:
    repo = FakeAchievementRepository(FOLLOWING_10)

    [item] = await _service(repo, _Counts(following=25)).list_progress(USER_ID)

    assert (item.current, item.goal) == (10, 10)


async def test_tg62_c5_an_unlocked_follow_achievement_stays_complete() -> None:
    repo = FakeAchievementRepository(FOLLOWERS_100)
    await repo.unlock(USER_ID, {FOLLOWERS_100.id})

    [item] = await _service(repo, _Counts(followers=3)).list_progress(USER_ID)

    assert (item.current, item.goal, item.unlocked) == (100, 100, True)


async def test_tg62_c5_without_a_counter_reader_the_follow_progress_is_zero() -> None:
    # ``follow_counts`` is optional: services built without it (older wiring) still
    # list the follow achievements, at 0 of the goal and without failing.
    repo = FakeAchievementRepository(FOLLOWERS_100, FOLLOWING_10, STREAK_7)

    items = await AchievementService(repo, _streak).list_progress(USER_ID)

    assert {i.achievement.kind: i.current for i in items} == {
        AchievementKind.FOLLOWERS: 0,
        AchievementKind.FOLLOWING: 0,
        AchievementKind.STREAK_DAYS: 5,
    }


async def test_tg62_c5_a_catalog_without_follow_goals_never_reads_the_counters() -> (
    None
):
    repo = FakeAchievementRepository(STREAK_7)
    counts = _Counts(followers=9, following=9)

    [item] = await _service(repo, counts).list_progress(USER_ID)

    assert item.current == 5
    assert counts.calls == []
