"""FollowService (TG-62, tasks #745 and #746) with the in-memory fakes.

Criterion 2 (rules): idempotent follow and unfollow, self-follow, accounts that
cannot be followed, blocks. Criterion 3 (API data): lists by cursor, the set of
followed ids and the public-profile numbers. Criterion 5 (achievements): a new
follow reports the TOTALS to the activity log, best-effort.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.application.follows.errors import INVALID_FOLLOW_CURSOR
from app.application.follows.follow_service import FOLLOWERS, FOLLOWING, FollowService
from app.application.shared.cursor import decode_cursor
from app.application.shared.errors import ForbiddenError, UnauthorizedError
from app.domain.achievements.models import (
    Achievement,
    AchievementCategory,
    AchievementKind,
)
from app.domain.follows.models import Follow, FollowCounts
from app.domain.shared.errors import (
    BusinessRuleViolation,
    NotFoundError,
    ValidationError,
)
from app.domain.users.models import AccountStatus, User
from tests.fakes.achievements import FakeAchievementRepository
from tests.fakes.activity_log import FakeActivityLog
from tests.fakes.follows import InMemoryFollowRepository
from tests.fakes.users import InMemoryUserRepository

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)


def _user(name: str, **overrides: object) -> User:
    user = User.create(
        google_sub=f"sub-{name}",
        email=f"{name}@example.test",
        display_name=name.title(),
        avatar_url=f"https://example.test/{name}.png",
    )
    return user.model_copy(update=overrides)


def _follow(follower: User, followed: User, minutes: int = 0) -> Follow:
    return Follow(
        id=uuid.uuid7(),
        follower_id=follower.id,
        followed_id=followed.id,
        created_at=NOW + timedelta(minutes=minutes),
    )


class World:
    """A service wired with the fakes, which keep the state between calls."""

    def __init__(
        self,
        *users: User,
        follows: tuple[Follow, ...] = (),
        blocks: tuple[tuple[uuid.UUID, uuid.UUID], ...] = (),
        activity_log: FakeActivityLog | None = None,
    ) -> None:
        self.repo = InMemoryFollowRepository(users, blocks, follows)
        self.users = InMemoryUserRepository(*users)
        self.log = activity_log or FakeActivityLog()
        self.service = FollowService(self.repo, self.users, self.log)


ADA = _user("ada")
GRACE = _user("grace")
LINUS = _user("linus")


# --- follow (criterion 2) ----------------------------------------------------------


async def test_tg62_c2_follow_stores_the_follow_of_the_session_user() -> None:
    world = World(ADA, GRACE)

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert list(world.repo.follows) == [(ADA.id, GRACE.id)]


async def test_tg62_c2_following_twice_is_a_success_with_a_single_row() -> None:
    world = World(ADA, GRACE)

    await world.service.follow(ADA.google_sub, GRACE.id)
    await world.service.follow(ADA.google_sub, GRACE.id)

    assert list(world.repo.follows) == [(ADA.id, GRACE.id)]


async def test_tg62_c2_following_oneself_is_cannot_follow_self() -> None:
    world = World(ADA)

    with pytest.raises(BusinessRuleViolation) as error:
        await world.service.follow(ADA.google_sub, ADA.id)

    assert error.value.code == "CANNOT_FOLLOW_SELF"
    assert world.repo.follows == {}
    assert world.log.records == []


@pytest.mark.parametrize(
    "target",
    [
        pytest.param(None, id="unknown"),
        pytest.param({"deleted_at": NOW}, id="deleted"),
    ],
)
async def test_tg62_c2_following_an_unknown_or_deleted_user_is_user_not_found(
    target: dict[str, object] | None,
) -> None:
    grace = _user("grace", **target) if target is not None else None
    world = World(ADA, *([grace] if grace else []))
    target_id = grace.id if grace else uuid.uuid7()

    with pytest.raises(NotFoundError) as error:
        await world.service.follow(ADA.google_sub, target_id)

    assert error.value.code == "USER_NOT_FOUND"
    assert world.repo.follows == {}
    assert world.log.records == []


@pytest.mark.parametrize("status", [AccountStatus.SUSPENDED, AccountStatus.BANNED])
async def test_tg62_c2_following_a_suspended_or_banned_user_is_not_followable(
    status: AccountStatus,
) -> None:
    grace = _user("grace", status=status)
    world = World(ADA, grace)

    with pytest.raises(BusinessRuleViolation) as error:
        await world.service.follow(ADA.google_sub, grace.id)

    assert error.value.code == "USER_NOT_FOLLOWABLE"
    assert world.repo.follows == {}
    assert world.log.records == []


@pytest.mark.parametrize("blocker", ["follower", "followed"])
async def test_tg62_c2_following_with_a_block_in_either_direction_is_follow_blocked(
    blocker: str,
) -> None:
    pair = (ADA.id, GRACE.id) if blocker == "follower" else (GRACE.id, ADA.id)
    world = World(ADA, GRACE, blocks=(pair,))

    with pytest.raises(BusinessRuleViolation) as error:
        await world.service.follow(ADA.google_sub, GRACE.id)

    assert error.value.code == "FOLLOW_BLOCKED"
    assert world.repo.follows == {}
    assert world.log.records == []


@pytest.mark.parametrize(
    ("actor", "exception", "code"),
    [
        pytest.param(None, UnauthorizedError, "INVALID_SESSION", id="unknown"),
        pytest.param(
            {"status": AccountStatus.SUSPENDED},
            ForbiddenError,
            "ACCOUNT_SUSPENDED",
            id="suspended",
        ),
        pytest.param(
            {"status": AccountStatus.BANNED},
            ForbiddenError,
            "ACCOUNT_SUSPENDED",
            id="banned",
        ),
        pytest.param(
            {"deleted_at": NOW},
            ForbiddenError,
            "ACCOUNT_DELETED",
            id="deleted",
        ),
    ],
)
async def test_tg62_c3_an_unusable_session_account_cannot_follow_unfollow_or_list(
    actor: dict[str, object] | None, exception: type[Exception], code: str
) -> None:
    ghost = _user("ghost", **actor) if actor is not None else _user("ghost")
    world = World(*([ghost] if actor is not None else []), GRACE)
    sub, service = ghost.google_sub, world.service
    calls: list[Callable[[], Awaitable[object]]] = [
        lambda: service.follow(sub, GRACE.id),
        lambda: service.unfollow(sub, GRACE.id),
        lambda: service.followers(sub, GRACE.id, 20, None),
        lambda: service.following(sub, GRACE.id, 20, None),
        lambda: service.following_ids(sub),
    ]

    for call in calls:
        with pytest.raises(exception) as error:
            await call()
        assert getattr(error.value, "code") == code  # noqa: B009
    assert world.repo.follows == {}
    assert world.log.records == []


# --- unfollow (criterion 2) --------------------------------------------------------


async def test_tg62_c2_unfollow_removes_the_follow_and_is_idempotent() -> None:
    world = World(ADA, GRACE, follows=(_follow(ADA, GRACE),))

    await world.service.unfollow(ADA.google_sub, GRACE.id)
    await world.service.unfollow(ADA.google_sub, GRACE.id)

    assert world.repo.follows == {}


async def test_tg62_c2_unfollow_does_not_touch_the_reverse_follow() -> None:
    world = World(ADA, GRACE, follows=(_follow(GRACE, ADA),))

    await world.service.unfollow(ADA.google_sub, GRACE.id)

    assert list(world.repo.follows) == [(GRACE.id, ADA.id)]


@pytest.mark.parametrize(
    "target",
    [
        pytest.param(None, id="unknown"),
        pytest.param({"deleted_at": NOW}, id="deleted"),
        pytest.param({"status": AccountStatus.SUSPENDED}, id="suspended"),
    ],
)
async def test_tg62_c2_unfollow_never_checks_the_target_like_unblock(
    target: dict[str, object] | None,
) -> None:
    grace = _user("grace", **target) if target is not None else None
    world = World(ADA, *([grace] if grace else []))
    target_id = grace.id if grace else uuid.uuid7()
    if grace is not None:
        world.repo.follows[(ADA.id, grace.id)] = _follow(ADA, grace)

    await world.service.unfollow(ADA.google_sub, target_id)

    assert world.repo.follows == {}


async def test_tg62_c2_unfollow_oneself_is_a_silent_no_op() -> None:
    world = World(ADA)

    await world.service.unfollow(ADA.google_sub, ADA.id)

    assert world.repo.follows == {}


# --- achievements (criterion 5) ----------------------------------------------------


def _records(log: FakeActivityLog) -> dict[tuple[uuid.UUID, str], int]:
    return {(user_id, name): value for user_id, name, value in log.records}


async def test_tg62_c5_a_new_follow_records_both_totals() -> None:
    world = World(ADA, GRACE)

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert sorted(world.log.records, key=lambda r: r[1]) == [
        (GRACE.id, "followers", 1),
        (ADA.id, "following", 1),
    ]


async def test_tg62_c5_the_recorded_values_are_the_totals_not_plus_one() -> None:
    # Ada already follows 2 users and Grace already has 4 followers.
    others = [_user(f"other{i}") for i in range(6)]
    seeded = (
        _follow(ADA, others[0]),
        _follow(ADA, others[1]),
        *(_follow(other, GRACE) for other in others[2:]),
    )
    world = World(ADA, GRACE, *others, follows=seeded)

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert _records(world.log) == {(ADA.id, "following"): 3, (GRACE.id, "followers"): 5}


async def test_tg62_c5_the_totals_leave_out_inactive_accounts() -> None:
    gone = _user("gone", deleted_at=NOW)
    away = _user("away", status=AccountStatus.SUSPENDED)
    world = World(
        ADA,
        GRACE,
        gone,
        away,
        follows=(_follow(ADA, gone), _follow(ADA, away), _follow(gone, GRACE)),
    )

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert _records(world.log) == {(ADA.id, "following"): 1, (GRACE.id, "followers"): 1}


async def test_tg62_c5_an_existing_follow_records_nothing() -> None:
    world = World(ADA, GRACE, follows=(_follow(ADA, GRACE),))

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert world.log.records == []


async def test_tg62_c5_unfollowing_records_nothing() -> None:
    world = World(ADA, GRACE, follows=(_follow(ADA, GRACE),))

    await world.service.unfollow(ADA.google_sub, GRACE.id)

    assert world.log.records == []


async def test_tg62_c5_a_failing_activity_log_does_not_fail_the_follow(
    caplog: pytest.LogCaptureFixture,
) -> None:
    world = World(ADA, GRACE, activity_log=FakeActivityLog(error=RuntimeError("boom")))

    with caplog.at_level(logging.WARNING):
        await world.service.follow(ADA.google_sub, GRACE.id)

    assert list(world.repo.follows) == [(ADA.id, GRACE.id)]
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert warnings, "a warning must be logged when the activity is not recorded"


async def test_tg62_c5_a_failure_of_one_record_does_not_skip_the_other() -> None:
    class FailsOnFollowing(FakeActivityLog):
        async def record(self, user_id: uuid.UUID, activity: str, value: int) -> None:
            if activity == "following":
                raise RuntimeError("boom")
            await super().record(user_id, activity, value)

    world = World(ADA, GRACE, activity_log=FailsOnFollowing())

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert world.log.records == [(GRACE.id, "followers", 1)]


def _social(code: str, kind: AchievementKind, threshold: int) -> Achievement:
    return Achievement(
        id=uuid.uuid4(),
        code=code,
        name=code,
        description="d",
        kind=kind,
        threshold=threshold,
        category=AchievementCategory.SOCIAL,
        position=1,
    )


async def test_tg62_c5_following_and_being_followed_unlock_the_first_achievements() -> (
    None
):
    from app.application.achievements.achievement_service import AchievementService

    satellit = _social("satellit", AchievementKind.FOLLOWERS, 1)
    orbita = _social("orbita_compartida", AchievementKind.FOLLOWING, 1)
    achievements = FakeAchievementRepository(satellit, orbita)

    async def no_streak(_: uuid.UUID) -> int:
        return 0

    real_log = AchievementService(achievements, no_streak)
    world = World(ADA, GRACE)
    world.service = FollowService(world.repo, world.users, real_log)

    await world.service.follow(ADA.google_sub, GRACE.id)

    assert await achievements.list_unlocked_ids(ADA.id) == {orbita.id}
    assert await achievements.list_unlocked_ids(GRACE.id) == {satellit.id}


async def test_tg62_c5_a_repeated_follow_and_an_unfollow_unlock_nothing_new() -> None:
    from app.application.achievements.achievement_service import AchievementService

    satellit = _social("satellit", AchievementKind.FOLLOWERS, 1)
    orbita = _social("orbita_compartida", AchievementKind.FOLLOWING, 1)
    achievements = FakeAchievementRepository(satellit, orbita)

    async def no_streak(_: uuid.UUID) -> int:
        return 0

    world = World(ADA, GRACE)
    world.service = FollowService(
        world.repo, world.users, AchievementService(achievements, no_streak)
    )
    await world.service.follow(ADA.google_sub, GRACE.id)
    calls = list(achievements.unlock_calls)

    await world.service.follow(ADA.google_sub, GRACE.id)
    await world.service.unfollow(ADA.google_sub, GRACE.id)

    assert achievements.unlock_calls == calls


async def test_tg62_c5_a_threshold_of_three_unlocks_at_the_third_follow_only() -> None:
    from app.application.achievements.achievement_service import AchievementService

    three = _social("following_3", AchievementKind.FOLLOWING, 3)
    achievements = FakeAchievementRepository(three)

    async def no_streak(_: uuid.UUID) -> int:
        return 0

    targets = [_user(f"t{i}") for i in range(3)]
    world = World(ADA, *targets)
    world.service = FollowService(
        world.repo, world.users, AchievementService(achievements, no_streak)
    )

    await world.service.follow(ADA.google_sub, targets[0].id)
    await world.service.follow(ADA.google_sub, targets[1].id)
    assert await achievements.list_unlocked_ids(ADA.id) == set()
    await world.service.follow(ADA.google_sub, targets[2].id)

    assert await achievements.list_unlocked_ids(ADA.id) == {three.id}


# --- lists and ids (criterion 3) ---------------------------------------------------


def _fans(count: int) -> tuple[list[User], tuple[Follow, ...]]:
    fans = [_user(f"fan{i}") for i in range(count)]
    return fans, tuple(_follow(fan, GRACE, minutes=i) for i, fan in enumerate(fans))


async def test_tg62_c3_followers_are_newest_first_with_the_viewer_relation() -> None:
    fans, follows = _fans(3)
    # Ada (the viewer) follows fan1 only.
    world = World(ADA, GRACE, *fans, follows=(*follows, _follow(ADA, fans[1])))

    page = await world.service.followers(ADA.google_sub, GRACE.id, 20, None)

    assert [i.user_id for i in page.items] == [f.id for f in reversed(fans)]
    assert [i.is_following for i in page.items] == [False, True, False]
    assert [i.display_name for i in page.items] == ["Fan2", "Fan1", "Fan0"]
    assert page.next_cursor is None


async def test_tg62_c3_following_lists_who_the_user_follows() -> None:
    world = World(
        ADA,
        GRACE,
        LINUS,
        follows=(_follow(GRACE, ADA, 1), _follow(GRACE, LINUS, 2), _follow(ADA, GRACE)),
    )

    page = await world.service.following(ADA.google_sub, GRACE.id, 20, None)

    assert [i.user_id for i in page.items] == [LINUS.id, ADA.id]


async def test_tg62_c3_pages_chain_through_the_opaque_cursor_without_gaps() -> None:
    fans, follows = _fans(5)
    world = World(ADA, GRACE, *fans, follows=follows)

    first = await world.service.followers(ADA.google_sub, GRACE.id, 2, None)
    assert first.next_cursor is not None
    second = await world.service.followers(
        ADA.google_sub, GRACE.id, 2, first.next_cursor
    )
    assert second.next_cursor is not None
    third = await world.service.followers(
        ADA.google_sub, GRACE.id, 2, second.next_cursor
    )

    seen = [i.user_id for page in (first, second, third) for i in page.items]
    assert seen == [f.id for f in reversed(fans)]
    assert third.next_cursor is None


async def test_tg62_c3_the_cursor_encodes_created_at_and_id_of_the_last_follow() -> (
    None
):
    fans, follows = _fans(3)
    world = World(ADA, GRACE, *fans, follows=follows)

    page = await world.service.followers(ADA.google_sub, GRACE.id, 2, None)

    assert page.next_cursor is not None
    last = follows[1]  # newest first: follows[2], follows[1]
    assert decode_cursor(page.next_cursor, "X") == (last.created_at, last.id)


@pytest.mark.parametrize("cursor", ["", "garbage", "e30", "bm90LWpzb24"])
@pytest.mark.parametrize("kind", ["followers", "following"])
async def test_tg62_c3_an_invalid_cursor_is_invalid_follow_cursor(
    kind: str, cursor: str
) -> None:
    world = World(ADA, GRACE)

    with pytest.raises(ValidationError) as error:
        await getattr(world.service, kind)(ADA.google_sub, GRACE.id, 20, cursor)

    assert error.value.code == INVALID_FOLLOW_CURSOR == "INVALID_FOLLOW_CURSOR"


@pytest.mark.parametrize("kind", ["followers", "following"])
@pytest.mark.parametrize(
    "target",
    [pytest.param(None, id="unknown"), pytest.param({"deleted_at": NOW}, id="deleted")],
)
async def test_tg62_c3_the_list_of_an_unknown_or_deleted_user_is_user_not_found(
    kind: str, target: dict[str, object] | None
) -> None:
    grace = _user("grace", **target) if target is not None else None
    world = World(ADA, *([grace] if grace else []))

    with pytest.raises(NotFoundError) as error:
        await getattr(world.service, kind)(
            ADA.google_sub, grace.id if grace else uuid.uuid7(), 20, None
        )

    assert error.value.code == "USER_NOT_FOUND"


async def test_tg62_c3_the_list_of_a_suspended_user_is_visible() -> None:
    grace = _user("grace", status=AccountStatus.SUSPENDED)
    world = World(ADA, grace, LINUS, follows=(_follow(LINUS, grace),))

    page = await world.service.followers(ADA.google_sub, grace.id, 20, None)

    assert [i.user_id for i in page.items] == [LINUS.id]


async def test_tg62_c3_following_ids_are_those_of_the_session_user_newest_first() -> (
    None
):
    world = World(
        ADA,
        GRACE,
        LINUS,
        follows=(
            _follow(ADA, GRACE, 1),
            _follow(ADA, LINUS, 2),
            _follow(GRACE, ADA, 3),
        ),
    )

    ids = await world.service.following_ids(ADA.google_sub)

    assert ids == [LINUS.id, GRACE.id]


async def test_tg62_c3_a_follow_then_an_unfollow_is_reflected_in_the_ids() -> None:
    world = World(ADA, GRACE)

    await world.service.follow(ADA.google_sub, GRACE.id)
    assert await world.service.following_ids(ADA.google_sub) == [GRACE.id]
    await world.service.unfollow(ADA.google_sub, GRACE.id)

    assert await world.service.following_ids(ADA.google_sub) == []


# --- public profile numbers (criterion 3) ------------------------------------------


async def test_tg62_c3_public_stats_give_the_counters_and_the_viewer_relation() -> None:
    fans, follows = _fans(3)
    world = World(ADA, GRACE, LINUS, *fans, follows=(*follows, _follow(GRACE, LINUS)))
    await world.service.follow(ADA.google_sub, GRACE.id)

    stats = await world.service.public_stats(ADA.id, GRACE.id)

    assert (stats.followers_count, stats.following_count, stats.is_following) == (
        4,
        1,
        True,
    )


async def test_tg62_c3_public_stats_is_following_is_false_without_a_follow() -> None:
    world = World(ADA, GRACE, follows=(_follow(GRACE, ADA),))

    stats = await world.service.public_stats(ADA.id, GRACE.id)

    assert (stats.followers_count, stats.following_count, stats.is_following) == (
        0,
        1,
        False,
    )


async def test_tg62_c3_public_stats_of_oneself_is_never_following() -> None:
    world = World(ADA, GRACE, follows=(_follow(GRACE, ADA), _follow(ADA, GRACE)))

    stats = await world.service.public_stats(ADA.id, ADA.id)

    assert (stats.followers_count, stats.following_count, stats.is_following) == (
        1,
        1,
        False,
    )


class _SingleStatementRepository(InMemoryFollowRepository):
    """Counts the reads of the profile numbers; the separate reads must not be used."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.stats: list[tuple[uuid.UUID, uuid.UUID]] = []

    async def counts(self, user_id: uuid.UUID) -> Any:
        raise AssertionError("public_stats must read counters and relation at once")

    async def is_following(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> bool:
        raise AssertionError("public_stats must read counters and relation at once")

    async def following_ids(
        self, user_id: uuid.UUID, limit: int | None = None
    ) -> list[uuid.UUID]:
        raise AssertionError("public_stats must not read the whole followed list")

    async def profile_stats(
        self, user_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> tuple[FollowCounts, bool]:
        self.stats.append((user_id, viewer_id))
        return await super().profile_stats(user_id, viewer_id)


class _NoUserLookups(InMemoryUserRepository):
    """The viewer comes resolved: any account lookup is a repeated query."""

    async def get_by_google_sub(self, google_sub: str) -> Any:
        raise AssertionError("public_stats must not resolve the session again")

    async def get_by_id(self, user_id: uuid.UUID) -> Any:
        raise AssertionError("public_stats must not look an account up")


async def test_tg62_c3_public_stats_is_one_read_and_resolves_no_session() -> None:
    # Review of PR #288: the profile did 5 queries in 3 sessions. The viewer id comes
    # already resolved by the profile lookup, and counters + relation are one read.
    repo = _SingleStatementRepository([ADA, GRACE], follows=[_follow(ADA, GRACE)])
    service = FollowService(repo, _NoUserLookups(ADA, GRACE), FakeActivityLog())

    stats = await service.public_stats(ADA.id, GRACE.id)

    assert (stats.followers_count, stats.following_count, stats.is_following) == (
        1,
        0,
        True,
    )
    assert repo.stats == [(GRACE.id, ADA.id)]


# --- the set of followed ids has a hard limit (review of PR #288) ------------------


class _LimitSpy(InMemoryFollowRepository):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.limits: list[int | None] = []

    async def following_ids(
        self, user_id: uuid.UUID, limit: int | None = None
    ) -> list[uuid.UUID]:
        self.limits.append(limit)
        return await super().following_ids(user_id, limit)


async def test_tg62_c3_following_ids_asks_the_repository_for_at_most_5000() -> None:
    # Decision of the review: a hard cap of 5000 ids (the contract stays a list of
    # ids, newest first). 5000 ids are ~190 KB of JSON: the cap bounds the response.
    repo = _LimitSpy([ADA, GRACE], follows=[_follow(ADA, GRACE)])
    service = FollowService(repo, InMemoryUserRepository(ADA, GRACE), FakeActivityLog())

    assert await service.following_ids(ADA.google_sub) == [GRACE.id]

    assert repo.limits == [5000]


async def test_tg62_c3_following_ids_returns_the_5000_newest_when_there_are_more() -> (
    None
):
    others = [_user(f"u{i}") for i in range(5001)]
    follows = tuple(_follow(ADA, other, minutes=i) for i, other in enumerate(others))
    world = World(ADA, *others, follows=follows)

    ids = await world.service.following_ids(ADA.google_sub)

    assert len(ids) == 5000
    assert ids[0] == others[-1].id
    assert others[0].id not in ids


# --- the activity names are the achievement kinds (review of PR #288) --------------


def test_tg62_c5_the_activity_names_are_the_achievement_kinds() -> None:
    assert AchievementKind.FOLLOWERS.value == FOLLOWERS
    assert AchievementKind.FOLLOWING.value == FOLLOWING


# --- who to notify (TG-876) --------------------------------------------------------


async def test_tg876_a_new_follow_returns_who_followed() -> None:
    world = World(ADA, GRACE)

    assert await world.service.follow(ADA.google_sub, GRACE.id) == ADA.id


async def test_tg876_following_who_is_already_followed_returns_nothing() -> None:
    # The app may send the same follow twice: only one notice.
    world = World(ADA, GRACE)
    await world.service.follow(ADA.google_sub, GRACE.id)

    assert await world.service.follow(ADA.google_sub, GRACE.id) is None


async def test_tg876_following_again_after_unfollowing_returns_who_followed() -> None:
    world = World(ADA, GRACE)
    await world.service.follow(ADA.google_sub, GRACE.id)
    await world.service.unfollow(ADA.google_sub, GRACE.id)

    assert await world.service.follow(ADA.google_sub, GRACE.id) == ADA.id
