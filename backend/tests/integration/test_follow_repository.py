"""SqlFollowRepository against PostgreSQL for real (TG-62, tasks #743 and #744).

Criterion 2 (rules): idempotent follow and unfollow, a block in either direction
gives BLOCKED. Criterion 3 (API data): counters, lists by cursor and the set of
followed ids, which leave out deleted, suspended and banned accounts.

Real commits (the concurrent tests need them). Each test cleans only its own
users, so the database is left as it was found.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.direct_chat.models import UserBlock
from app.domain.follows.models import (
    Follow,
    FollowCounts,
    FollowCursor,
    FollowOutcome,
)
from app.domain.follows.ports import FollowRepository
from app.domain.shared.errors import NotFoundError
from app.domain.users.models import AccountStatus, User
from app.infrastructure.direct_chat.repository import SqlUserBlockRepository
from app.infrastructure.follows.repository import SqlFollowRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)
PREFIX = "follow-repo"
# Explicit and in order: user_blocks and user_identities are not cascades.
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM follows WHERE follower_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
        " OR followed_id IN (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_blocks WHERE blocker_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
        " OR blocked_id IN (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
)
FOLLOW_ROWS = text(
    "SELECT id, created_at FROM follows"
    " WHERE follower_id = :follower AND followed_id = :followed"
)
COUNT_BETWEEN = text(
    "SELECT count(*) FROM follows WHERE follower_id IN (:a, :b)"
    " AND followed_id IN (:a, :b)"
)


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_schema_at_head: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%"})
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def follows(sessions: async_sessionmaker[AsyncSession]) -> FollowRepository:
    repository: FollowRepository = SqlFollowRepository(sessions)
    return repository


async def _user(
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
    *,
    name: str = "Ada",
    status: AccountStatus = AccountStatus.ACTIVE,
    deleted: bool = False,
) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    user = await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name=name,
            avatar_url=f"https://example.test/{unique}.png",
        )
    )
    async with engine.begin() as connection:
        await connection.execute(
            text(
                "UPDATE users SET status = :status,"
                " deleted_at = CASE WHEN :deleted THEN now() END WHERE id = :id"
            ),
            {"status": status.value, "deleted": deleted, "id": user.id},
        )
    return user


def _follow(follower: User, followed: User, minutes: int = 0) -> Follow:
    return Follow(
        id=uuid.uuid7(),
        follower_id=follower.id,
        followed_id=followed.id,
        created_at=NOW + timedelta(minutes=minutes),
    )


async def _count(engine: AsyncEngine, a: User, b: User) -> int:
    async with engine.connect() as connection:
        return int(await connection.scalar(COUNT_BETWEEN, {"a": a.id, "b": b.id}) or 0)


# --- follow / unfollow (criterion 2) ---------------------------------------------


async def test_tg62_c2_follow_creates_the_row_with_the_id_and_time_of_the_follow(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    follow = _follow(ada, grace)

    outcome = await follows.follow(follow)

    assert outcome is FollowOutcome.CREATED
    async with engine.connect() as connection:
        row = (
            await connection.execute(
                FOLLOW_ROWS, {"follower": ada.id, "followed": grace.id}
            )
        ).one()
    assert tuple(row) == (follow.id, follow.created_at)


async def test_tg62_c2_following_twice_is_existing_and_keeps_the_first_row(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    first = _follow(ada, grace)

    outcomes = [
        await follows.follow(first),
        await follows.follow(_follow(ada, grace, minutes=5)),
    ]

    assert outcomes == [FollowOutcome.CREATED, FollowOutcome.EXISTING]
    async with engine.connect() as connection:
        rows = (
            await connection.execute(
                FOLLOW_ROWS, {"follower": ada.id, "followed": grace.id}
            )
        ).all()
    assert [tuple(row) for row in rows] == [(first.id, first.created_at)]


async def test_tg62_c2_concurrent_follows_create_a_single_row(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)

    outcomes = await asyncio.gather(
        *(follows.follow(_follow(ada, grace)) for _ in range(8))
    )

    assert outcomes.count(FollowOutcome.CREATED) == 1
    assert outcomes.count(FollowOutcome.EXISTING) == 7
    assert await _count(engine, ada, grace) == 1


async def test_tg62_c2_follow_is_directional(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)

    await follows.follow(_follow(ada, grace))
    reverse = await follows.follow(_follow(grace, ada))

    assert reverse is FollowOutcome.CREATED
    assert await _count(engine, ada, grace) == 2


async def test_tg62_c2_unfollow_removes_only_that_direction(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    await follows.follow(_follow(ada, grace))
    await follows.follow(_follow(grace, ada))

    await follows.unfollow(ada.id, grace.id)

    assert await follows.following_ids(ada.id) == []
    assert await follows.following_ids(grace.id) == [ada.id]


async def test_tg62_c2_unfollow_is_idempotent_even_if_never_followed(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)

    await follows.unfollow(ada.id, grace.id)
    await follows.follow(_follow(ada, grace))
    await follows.unfollow(ada.id, grace.id)
    await follows.unfollow(ada.id, grace.id)

    assert await _count(engine, ada, grace) == 0


async def test_tg62_c2_unfollow_works_on_a_suspended_deleted_or_unknown_user(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # Decision 5: unfollowing always works, whatever the state of the other account.
    ada = await _user(sessions, engine)
    suspended = await _user(sessions, engine, status=AccountStatus.SUSPENDED)
    gone = await _user(sessions, engine, deleted=True)
    await follows.follow(_follow(ada, suspended))
    await follows.follow(_follow(ada, gone))

    await follows.unfollow(ada.id, suspended.id)
    await follows.unfollow(ada.id, gone.id)
    await follows.unfollow(ada.id, uuid.uuid7())

    assert await _count(engine, ada, suspended) == 0
    assert await _count(engine, ada, gone) == 0


# --- blocks (criterion 2, decision 6) --------------------------------------------


@pytest.mark.parametrize("blocker_is_follower", [True, False])
async def test_tg62_c2_a_block_in_either_direction_gives_blocked_and_no_row(
    blocker_is_follower: bool,
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    blocker, blocked = (ada, grace) if blocker_is_follower else (grace, ada)
    await SqlUserBlockRepository(sessions).block(
        UserBlock.create(blocker.id, blocked.id)
    )

    outcome = await follows.follow(_follow(ada, grace))

    assert outcome is FollowOutcome.BLOCKED
    assert await _count(engine, ada, grace) == 0


async def test_tg62_c2_after_unblocking_the_user_can_be_followed_again(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    blocks = SqlUserBlockRepository(sessions)
    await blocks.block(UserBlock.create(grace.id, ada.id))
    assert await follows.follow(_follow(ada, grace)) is FollowOutcome.BLOCKED

    await blocks.unblock(grace.id, ada.id)

    assert await follows.follow(_follow(ada, grace)) is FollowOutcome.CREATED


async def test_tg62_c2_a_block_of_another_pair_does_not_block_the_follow(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace, linus = [await _user(sessions, engine) for _ in range(3)]
    await SqlUserBlockRepository(sessions).block(UserBlock.create(ada.id, linus.id))

    assert await follows.follow(_follow(ada, grace)) is FollowOutcome.CREATED


async def test_tg62_c2_following_and_blocking_at_once_never_leave_a_follow_behind(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # Both take lock_pair, so one runs fully before the other: if the block comes
    # last it deletes the follow; if it comes first the follow is BLOCKED.
    blocks = SqlUserBlockRepository(sessions)
    for _ in range(10):
        ada, grace = await _user(sessions, engine), await _user(sessions, engine)

        await asyncio.gather(
            follows.follow(_follow(ada, grace)),
            blocks.block(UserBlock.create(grace.id, ada.id)),
        )

        assert await _count(engine, ada, grace) == 0


# --- exclusions (decision 5) -----------------------------------------------------


async def test_tg62_c3_counts_are_zero_without_follows(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)

    assert await follows.counts(ada.id) == FollowCounts(followers=0, following=0)


async def test_tg62_c3_counts_have_both_directions_apart(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace, linus = [await _user(sessions, engine) for _ in range(3)]
    await follows.follow(_follow(grace, ada))
    await follows.follow(_follow(linus, ada))
    await follows.follow(_follow(ada, grace))

    assert await follows.counts(ada.id) == FollowCounts(followers=2, following=1)
    assert await follows.counts(grace.id) == FollowCounts(followers=1, following=1)


@pytest.mark.parametrize(
    ("status", "deleted"),
    [
        (AccountStatus.ACTIVE, True),
        (AccountStatus.SUSPENDED, False),
        (AccountStatus.BANNED, False),
    ],
)
async def test_tg62_c3_counts_leave_out_deleted_suspended_and_banned_accounts(
    status: AccountStatus,
    deleted: bool,
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, active = await _user(sessions, engine), await _user(sessions, engine)
    hidden = await _user(sessions, engine, status=status, deleted=deleted)
    for other in (active, hidden):
        await follows.follow(_follow(ada, other))
        await follows.follow(_follow(other, ada))

    assert await follows.counts(ada.id) == FollowCounts(followers=1, following=1)


async def test_tg62_c3_following_ids_are_the_active_followed_users_newest_first(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)
    first, second = await _user(sessions, engine), await _user(sessions, engine)
    gone = await _user(sessions, engine, deleted=True)
    suspended = await _user(sessions, engine, status=AccountStatus.SUSPENDED)
    banned = await _user(sessions, engine, status=AccountStatus.BANNED)
    for minutes, other in enumerate((first, gone, suspended, banned, second)):
        await follows.follow(_follow(ada, other, minutes))

    assert await follows.following_ids(ada.id) == [second.id, first.id]


async def test_tg62_c3_following_ids_of_a_user_that_follows_nobody_is_empty(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    await follows.follow(_follow(grace, ada))

    assert await follows.following_ids(ada.id) == []


# --- lists (criterion 3) ---------------------------------------------------------


async def test_tg62_c3_followers_list_has_the_profile_of_each_follower_newest_first(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine, name="Ada")
    grace = await _user(sessions, engine, name="Grace")
    linus = await _user(sessions, engine, name="Linus")
    await follows.follow(_follow(grace, ada, minutes=1))
    await follows.follow(_follow(linus, ada, minutes=2))

    page = await follows.list_followers(ada.id, ada.id, None, 10)

    assert [
        (item.user_id, item.display_name, item.avatar_url, item.followed_at)
        for item in page.items
    ] == [
        (linus.id, "Linus", linus.avatar_url, NOW + timedelta(minutes=2)),
        (grace.id, "Grace", grace.avatar_url, NOW + timedelta(minutes=1)),
    ]
    assert page.next_cursor is None


async def test_tg62_c3_following_list_has_the_followed_users_not_the_followers(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace, linus = [await _user(sessions, engine) for _ in range(3)]
    await follows.follow(_follow(ada, grace, minutes=1))
    await follows.follow(_follow(linus, ada, minutes=2))

    page = await follows.list_following(ada.id, ada.id, None, 10)

    assert [item.user_id for item in page.items] == [grace.id]


async def test_tg62_c3_is_following_is_the_one_of_the_viewer_not_of_the_owner(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace, linus, viewer = [await _user(sessions, engine) for _ in range(4)]
    await follows.follow(_follow(grace, ada, minutes=1))
    await follows.follow(_follow(linus, ada, minutes=2))
    await follows.follow(_follow(viewer, grace, minutes=3))
    # What Ada herself follows must not leak into the viewer's flags.
    await follows.follow(_follow(ada, linus, minutes=4))

    page = await follows.list_followers(ada.id, viewer.id, None, 10)

    assert [(item.user_id, item.is_following) for item in page.items] == [
        (linus.id, False),
        (grace.id, True),
    ]


async def test_tg62_c3_lists_leave_out_deleted_suspended_and_banned_accounts(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, active = await _user(sessions, engine), await _user(sessions, engine)
    others = [
        await _user(sessions, engine, deleted=True),
        await _user(sessions, engine, status=AccountStatus.SUSPENDED),
        await _user(sessions, engine, status=AccountStatus.BANNED),
    ]
    for minutes, other in enumerate([active, *others]):
        await follows.follow(_follow(other, ada, minutes))
        await follows.follow(_follow(ada, other, minutes))

    followers = await follows.list_followers(ada.id, ada.id, None, 10)
    following = await follows.list_following(ada.id, ada.id, None, 10)

    assert [item.user_id for item in followers.items] == [active.id]
    assert [item.user_id for item in following.items] == [active.id]


async def test_tg62_c3_a_hidden_account_does_not_take_a_place_in_the_page(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # The filter is in the query: a page of 2 is 2 visible users, not 2 rows with
    # a gap, and the next cursor does not announce a page of hidden users only.
    ada = await _user(sessions, engine)
    visible = [await _user(sessions, engine) for _ in range(2)]
    hidden = await _user(sessions, engine, status=AccountStatus.BANNED)
    await follows.follow(_follow(visible[0], ada, minutes=1))
    await follows.follow(_follow(visible[1], ada, minutes=2))
    await follows.follow(_follow(hidden, ada, minutes=3))

    page = await follows.list_followers(ada.id, ada.id, None, 2)

    assert [item.user_id for item in page.items] == [visible[1].id, visible[0].id]
    assert page.next_cursor is None


async def test_tg62_c3_lists_of_a_user_without_follows_are_empty(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)

    followers = await follows.list_followers(ada.id, ada.id, None, 10)
    following = await follows.list_following(ada.id, ada.id, None, 10)

    assert (followers.items, followers.next_cursor) == ([], None)
    assert (following.items, following.next_cursor) == ([], None)


# --- keyset pagination (criterion 3) ---------------------------------------------


async def _five_followers(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> tuple[User, list[User], list[Follow]]:
    ada = await _user(sessions, engine)
    users = [await _user(sessions, engine) for _ in range(5)]
    rows = [_follow(user, ada, minutes=minute) for minute, user in enumerate(users)]
    for row in rows:
        await follows.follow(row)
    return ada, users, rows


async def test_tg62_c3_a_full_page_has_a_cursor_at_its_last_follow(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, users, rows = await _five_followers(follows, sessions, engine)

    page = await follows.list_followers(ada.id, ada.id, None, 2)

    assert [item.user_id for item in page.items] == [users[4].id, users[3].id]
    # The cursor is the (created_at, id) of the last row of the page.
    assert page.next_cursor == FollowCursor(at=rows[3].created_at, id=rows[3].id)


async def test_tg62_c3_the_cursor_continues_where_the_page_ended(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, users, _ = await _five_followers(follows, sessions, engine)
    first = await follows.list_followers(ada.id, ada.id, None, 2)

    second = await follows.list_followers(ada.id, ada.id, first.next_cursor, 2)

    assert [item.user_id for item in second.items] == [users[2].id, users[1].id]
    assert second.next_cursor is not None


async def test_tg62_c3_the_last_page_has_no_cursor(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, users, _ = await _five_followers(follows, sessions, engine)
    first = await follows.list_followers(ada.id, ada.id, None, 2)
    second = await follows.list_followers(ada.id, ada.id, first.next_cursor, 2)

    last = await follows.list_followers(ada.id, ada.id, second.next_cursor, 2)

    assert [item.user_id for item in last.items] == [users[0].id]
    assert last.next_cursor is None


async def test_tg62_c3_a_limit_equal_to_the_total_has_no_cursor(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, users, _ = await _five_followers(follows, sessions, engine)

    page = await follows.list_followers(ada.id, ada.id, None, 5)

    assert len(page.items) == 5
    assert page.next_cursor is None
    assert [item.user_id for item in page.items] == [u.id for u in reversed(users)]


async def test_tg62_c3_a_limit_one_below_the_total_has_a_cursor(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, _, _ = await _five_followers(follows, sessions, engine)

    page = await follows.list_followers(ada.id, ada.id, None, 4)

    assert len(page.items) == 4
    assert page.next_cursor is not None


async def test_tg62_c3_follows_with_the_same_time_are_ordered_by_id_without_gaps(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)
    users = [await _user(sessions, engine) for _ in range(5)]
    rows = sorted((_follow(user, ada, minutes=0) for user in users), key=lambda f: f.id)
    for row in rows:
        await follows.follow(row)

    seen: list[uuid.UUID] = []
    cursor: FollowCursor | None = None
    while True:
        page = await follows.list_followers(ada.id, ada.id, cursor, 2)
        seen += [item.user_id for item in page.items]
        cursor = page.next_cursor
        if cursor is None:
            break

    # id descending inside the same instant; every row once.
    assert seen == [row.follower_id for row in reversed(rows)]


async def test_tg62_c3_paging_the_following_list_visits_every_user_once(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)
    users = [await _user(sessions, engine) for _ in range(5)]
    for minute, user in enumerate(users):
        await follows.follow(_follow(ada, user, minutes=minute))

    seen: list[uuid.UUID] = []
    cursor: FollowCursor | None = None
    while True:
        page = await follows.list_following(ada.id, ada.id, cursor, 2)
        seen += [item.user_id for item in page.items]
        cursor = page.next_cursor
        if cursor is None:
            break

    assert seen == [user.id for user in reversed(users)]


# --- review of PR 1: unknown users and the limit ----------------------------------


@pytest.mark.parametrize("unknown", ["follower", "followed"])
async def test_tg62_c2_following_with_an_unknown_user_is_user_not_found(
    unknown: str,
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # The FK violation becomes USER_NOT_FOUND, not a 500 (gestio-errors).
    ada = await _user(sessions, engine)
    ghost = User.create(
        google_sub="sub-follow-repo-ghost",
        email=f"{PREFIX}-ghost@example.test",
        display_name="Ghost",
    )
    follow = _follow(ada, ghost) if unknown == "followed" else _follow(ghost, ada)

    with pytest.raises(NotFoundError) as error:
        await follows.follow(follow)

    assert error.value.code == "USER_NOT_FOUND"
    assert await _count(engine, ada, ghost) == 0


@pytest.mark.parametrize("limit", [0, -1])
async def test_tg62_c3_a_limit_below_one_is_a_value_error(
    limit: int,
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)

    with pytest.raises(ValueError, match="limit"):
        await follows.list_followers(ada.id, ada.id, None, limit)
    with pytest.raises(ValueError, match="limit"):
        await follows.list_following(ada.id, ada.id, None, limit)


# --- keyset queries use the composite indexes -------------------------------------

KEYSET_PLAN = (
    "EXPLAIN SELECT id, created_at FROM follows WHERE {column} = :owner"
    " ORDER BY created_at DESC, id DESC LIMIT 3"
)


@pytest.mark.parametrize("column", ["followed_id", "follower_id"])
async def test_tg62_c3_the_keyset_order_is_served_by_an_index_without_a_sort(
    column: str, engine: AsyncEngine
) -> None:
    # Not only that the index exists: the planner uses it for the page order.
    async with engine.connect() as connection:
        await connection.execute(text("SET enable_seqscan = off"))
        plan = "\n".join(
            (
                await connection.scalars(
                    text(KEYSET_PLAN.format(column=column)),
                    {"owner": uuid.uuid4()},
                )
            ).all()
        )

    assert "Index" in plan, plan
    assert "Sort" not in plan, plan


# --- is_following (criterion 3: the viewer relation of the public profile) --------


async def test_tg62_c3_is_following_tells_whether_the_follower_follows_the_followed(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    assert await follows.is_following(ada.id, grace.id) is False

    await follows.follow(_follow(ada, grace))

    assert await follows.is_following(ada.id, grace.id) is True


async def test_tg62_c3_is_following_is_directional(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)

    await follows.follow(_follow(ada, grace))

    assert await follows.is_following(grace.id, ada.id) is False


async def test_tg62_c3_is_following_is_false_after_unfollowing(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    await follows.follow(_follow(ada, grace))

    await follows.unfollow(ada.id, grace.id)

    assert await follows.is_following(ada.id, grace.id) is False


@pytest.mark.parametrize(
    ("status", "deleted"),
    [
        pytest.param(AccountStatus.SUSPENDED, False, id="suspended"),
        pytest.param(AccountStatus.BANNED, False, id="banned"),
        pytest.param(AccountStatus.ACTIVE, True, id="deleted"),
    ],
)
async def test_tg62_c3_is_following_is_false_when_the_followed_is_not_active(
    status: AccountStatus,
    deleted: bool,
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # Same rule as following_ids: the row exists but the account is gone for the app.
    ada = await _user(sessions, engine)
    other = await _user(sessions, engine, status=status, deleted=deleted)
    await follows.follow(_follow(ada, other))

    assert await follows.is_following(ada.id, other.id) is False


async def test_tg62_c3_is_following_an_unknown_user_is_false(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)

    assert await follows.is_following(ada.id, uuid.uuid7()) is False


@pytest.mark.parametrize("followed", [True, False])
async def test_tg62_c3_is_following_takes_a_single_statement(
    followed: bool,
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
    captured_sql: list[tuple[str, Any]],
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    if followed:
        await follows.follow(_follow(ada, grace))
    captured_sql.clear()

    result = await follows.is_following(ada.id, grace.id)

    assert result is followed
    assert len(captured_sql) == 1


# --- following_ids with a hard limit and the profile numbers in one statement ------


async def test_tg62_c3_following_ids_with_a_limit_keeps_the_newest(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)
    others = [await _user(sessions, engine) for _ in range(3)]
    for minutes, other in enumerate(others):
        await follows.follow(_follow(ada, other, minutes))

    ids = await follows.following_ids(ada.id, limit=2)

    assert ids == [others[2].id, others[1].id]


async def test_tg62_c3_following_ids_limit_is_applied_after_leaving_out_inactive(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # The newest followed account is gone: the limit counts only what is returned.
    ada = await _user(sessions, engine)
    kept = await _user(sessions, engine)
    older = await _user(sessions, engine)
    gone = await _user(sessions, engine, deleted=True)
    await follows.follow(_follow(ada, older, 0))
    await follows.follow(_follow(ada, kept, 1))
    await follows.follow(_follow(ada, gone, 2))

    assert await follows.following_ids(ada.id, limit=2) == [kept.id, older.id]


async def test_tg62_c3_profile_stats_give_counters_and_the_viewer_relation(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    ada = await _user(sessions, engine)
    grace = await _user(sessions, engine)
    linus = await _user(sessions, engine)
    gone = await _user(sessions, engine, deleted=True)
    await follows.follow(_follow(ada, grace))
    await follows.follow(_follow(linus, grace))
    await follows.follow(_follow(gone, grace))
    await follows.follow(_follow(grace, linus))

    counts, following = await follows.profile_stats(grace.id, ada.id)

    assert (counts.followers, counts.following, following) == (2, 1, True)
    assert (await follows.profile_stats(grace.id, grace.id))[1] is False
    assert (await follows.profile_stats(ada.id, grace.id))[1] is False


async def test_tg62_c3_profile_stats_take_a_single_statement(
    follows: FollowRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
    captured_sql: list[tuple[str, Any]],
) -> None:
    ada, grace = await _user(sessions, engine), await _user(sessions, engine)
    await follows.follow(_follow(ada, grace))
    captured_sql.clear()

    await follows.profile_stats(grace.id, ada.id)

    assert len(captured_sql) == 1
