"""The in-memory follow repository keeps the contract of the SQL one (TG-62).

The fake remembers its state (lesson TG-666): what one call writes, the next
one reads. The SQL repository has the same scenarios against PostgreSQL in
``tests/integration/test_follow_repository.py``.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.domain.follows.models import Follow, FollowCursor, FollowOutcome
from app.domain.shared.errors import NotFoundError
from app.domain.users.models import AccountStatus, User
from tests.fakes.follows import InMemoryFollowRepository

T0 = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)


def _user(
    name: str, *, status: AccountStatus = AccountStatus.ACTIVE, deleted: bool = False
) -> User:
    return User.create(
        google_sub=f"sub-{name}", email=f"{name}@example.test", display_name=name
    ).model_copy(update={"status": status, "deleted_at": T0 if deleted else None})


def _follow(follower: User, followed: User, minutes: int = 0) -> Follow:
    return Follow(
        id=uuid.uuid7(),
        follower_id=follower.id,
        followed_id=followed.id,
        created_at=T0 + timedelta(minutes=minutes),
    )


async def test_tg62_c2_follow_is_idempotent_and_keeps_the_first_row() -> None:
    ada, grace = _user("ada"), _user("grace")
    repo = InMemoryFollowRepository([ada, grace])
    first = _follow(ada, grace)

    outcomes = [await repo.follow(first), await repo.follow(_follow(ada, grace))]

    assert outcomes == [FollowOutcome.CREATED, FollowOutcome.EXISTING]
    assert list(repo.follows.values()) == [first]


async def test_tg62_c2_unfollow_removes_only_that_direction_and_is_idempotent() -> None:
    ada, grace = _user("ada"), _user("grace")
    repo = InMemoryFollowRepository([ada, grace])
    await repo.follow(_follow(ada, grace))
    await repo.follow(_follow(grace, ada))

    await repo.unfollow(ada.id, grace.id)
    await repo.unfollow(ada.id, grace.id)

    assert await repo.following_ids(ada.id) == []
    assert await repo.following_ids(grace.id) == [ada.id]


async def test_tg62_c2_a_block_in_either_direction_gives_blocked() -> None:
    ada, grace = _user("ada"), _user("grace")
    repo = InMemoryFollowRepository([ada, grace], blocks=[(grace.id, ada.id)])

    assert await repo.follow(_follow(ada, grace)) is FollowOutcome.BLOCKED
    assert await repo.follow(_follow(grace, ada)) is FollowOutcome.BLOCKED
    assert repo.follows == {}


async def test_tg62_c2_blocking_drops_both_follows_and_unblocking_keeps_them_gone() -> (
    None
):
    ada, grace = _user("ada"), _user("grace")
    repo = InMemoryFollowRepository([ada, grace])
    await repo.follow(_follow(ada, grace))
    await repo.follow(_follow(grace, ada))

    repo.block(ada.id, grace.id)
    repo.unblock(ada.id, grace.id)

    assert repo.follows == {}
    assert await repo.follow(_follow(ada, grace)) is FollowOutcome.CREATED


async def test_tg62_c3_counts_and_ids_skip_deleted_suspended_and_banned() -> None:
    ada = _user("ada")
    active = _user("active")
    gone = _user("gone", deleted=True)
    suspended = _user("suspended", status=AccountStatus.SUSPENDED)
    banned = _user("banned", status=AccountStatus.BANNED)
    repo = InMemoryFollowRepository([ada, active, gone, suspended, banned])
    for other in (active, gone, suspended, banned):
        await repo.follow(_follow(ada, other))
        await repo.follow(_follow(other, ada))

    counts = await repo.counts(ada.id)

    assert (counts.followers, counts.following) == (1, 1)
    assert await repo.following_ids(ada.id) == [active.id]


async def test_tg62_c3_lists_are_newest_first_with_is_following_of_the_viewer() -> None:
    ada, grace, linus, viewer = (_user(n) for n in ("ada", "grace", "linus", "viewer"))
    repo = InMemoryFollowRepository([ada, grace, linus, viewer])
    await repo.follow(_follow(grace, ada, minutes=1))
    await repo.follow(_follow(linus, ada, minutes=2))
    await repo.follow(_follow(viewer, grace, minutes=3))

    page = await repo.list_followers(ada.id, viewer.id, None, 10)

    assert [(i.user_id, i.is_following) for i in page.items] == [
        (linus.id, False),
        (grace.id, True),
    ]
    assert page.next_cursor is None


async def test_tg62_c3_paging_with_a_cursor_visits_every_row_once() -> None:
    ada = _user("ada")
    others = [_user(f"u{n}") for n in range(5)]
    repo = InMemoryFollowRepository([ada, *others])
    for minute, other in enumerate(others):
        await repo.follow(_follow(other, ada, minutes=minute))

    seen: list[uuid.UUID] = []
    cursor: FollowCursor | None = None
    while True:
        page = await repo.list_followers(ada.id, ada.id, cursor, 2)
        seen += [item.user_id for item in page.items]
        cursor = page.next_cursor
        if cursor is None:
            break

    assert seen == [other.id for other in reversed(others)]


@pytest.mark.parametrize("unknown", ["follower", "followed"])
async def test_tg62_c2_following_with_an_unknown_user_is_not_found(
    unknown: str,
) -> None:
    # Same as the FK of the SQL repository: USER_NOT_FOUND, nothing stored.
    ada, grace = _user("ada"), _user("grace")
    repo = InMemoryFollowRepository([grace] if unknown == "follower" else [ada])

    with pytest.raises(NotFoundError) as error:
        await repo.follow(_follow(ada, grace))

    assert error.value.code == "USER_NOT_FOUND"
    assert repo.follows == {}


@pytest.mark.parametrize("limit", [0, -1])
async def test_tg62_c3_a_limit_below_one_is_a_value_error(limit: int) -> None:
    ada = _user("ada")
    repo = InMemoryFollowRepository([ada])

    with pytest.raises(ValueError, match="limit"):
        await repo.list_followers(ada.id, ada.id, None, limit)
    with pytest.raises(ValueError, match="limit"):
        await repo.list_following(ada.id, ada.id, None, limit)


async def test_tg62_c3_is_following_is_directional_and_follows_the_unfollow() -> None:
    ada, grace = _user("ada"), _user("grace")
    repo = InMemoryFollowRepository([ada, grace])
    assert await repo.is_following(ada.id, grace.id) is False

    await repo.follow(_follow(ada, grace))

    assert await repo.is_following(ada.id, grace.id) is True
    assert await repo.is_following(grace.id, ada.id) is False
    await repo.unfollow(ada.id, grace.id)
    assert await repo.is_following(ada.id, grace.id) is False


async def test_tg62_c3_is_following_is_false_for_a_deleted_suspended_or_banned() -> (
    None
):
    ada = _user("ada")
    others = [
        _user("gone", deleted=True),
        _user("suspended", status=AccountStatus.SUSPENDED),
        _user("banned", status=AccountStatus.BANNED),
    ]
    repo = InMemoryFollowRepository([ada, *others])
    for other in others:
        await repo.follow(_follow(ada, other))

    for other in others:
        assert await repo.is_following(ada.id, other.id) is False


async def test_tg62_c3_is_following_an_unknown_user_is_false() -> None:
    ada = _user("ada")
    repo = InMemoryFollowRepository([ada])

    assert await repo.is_following(ada.id, uuid.uuid7()) is False


async def test_tg62_c3_profile_stats_give_the_counters_of_the_user_and_the_viewer() -> (
    None
):
    ada, grace, linus = _user("ada"), _user("grace"), _user("linus")
    repo = InMemoryFollowRepository([ada, grace, linus])
    await repo.follow(_follow(ada, grace))
    await repo.follow(_follow(linus, grace))
    await repo.follow(_follow(grace, linus))

    counts, following = await repo.profile_stats(grace.id, ada.id)

    assert (counts.followers, counts.following, following) == (2, 1, True)
    assert (await repo.profile_stats(grace.id, grace.id))[1] is False
    assert (await repo.profile_stats(ada.id, grace.id))[1] is False


async def test_tg62_c3_following_ids_with_a_limit_keeps_the_newest() -> None:
    ada, others = _user("ada"), [_user(f"u{i}") for i in range(3)]
    repo = InMemoryFollowRepository([ada, *others])
    for minutes, other in enumerate(others):
        await repo.follow(_follow(ada, other, minutes))

    assert await repo.following_ids(ada.id, limit=2) == [others[2].id, others[1].id]
    assert await repo.following_ids(ada.id) == [o.id for o in reversed(others)]
