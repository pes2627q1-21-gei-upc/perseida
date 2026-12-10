"""Blocking removes the follows of the pair (TG-62, task #744, decision 6).

``SqlUserBlockRepository.block`` (TG-65) also deletes A->B and B->A in the same
transaction; unblocking does not bring them back. The follows are written with
plain SQL here, so these tests fail on the behaviour of ``block`` and not on the
repository of follows.

Real commits. Each test cleans only its own users, so the database is left as it
was found.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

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
from app.domain.users.models import User
from app.infrastructure.direct_chat.repository import SqlUserBlockRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "follow-block"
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
INSERT_FOLLOW = text(
    "INSERT INTO follows (follower_id, followed_id) VALUES (:follower, :followed)"
)
FOLLOWS_OF = text(
    "SELECT follower_id, followed_id FROM follows"
    " WHERE follower_id = :user OR followed_id = :user"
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


async def _user(sessions: async_sessionmaker[AsyncSession]) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    return await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )


async def _follow(engine: AsyncEngine, follower: User, followed: User) -> None:
    async with engine.begin() as connection:
        await connection.execute(
            INSERT_FOLLOW, {"follower": follower.id, "followed": followed.id}
        )


async def _follows_of(
    engine: AsyncEngine, user: User
) -> set[tuple[uuid.UUID, uuid.UUID]]:
    async with engine.connect() as connection:
        rows = await connection.execute(FOLLOWS_OF, {"user": user.id})
        return {(row[0], row[1]) for row in rows}


async def test_tg62_c2_blocking_removes_the_follows_of_both_directions(
    sessions: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    ada, grace = await _user(sessions), await _user(sessions)
    await _follow(engine, ada, grace)
    await _follow(engine, grace, ada)

    await SqlUserBlockRepository(sessions).block(UserBlock.create(ada.id, grace.id))

    assert await _follows_of(engine, ada) == set()


async def test_tg62_c2_blocking_removes_the_follow_of_the_blocked_user_only(
    sessions: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    # The blocked user followed the blocker and the blocker never followed back.
    ada, grace = await _user(sessions), await _user(sessions)
    await _follow(engine, grace, ada)

    await SqlUserBlockRepository(sessions).block(UserBlock.create(ada.id, grace.id))

    assert await _follows_of(engine, ada) == set()


async def test_tg62_c2_blocking_removes_the_follow_of_the_blocker_only(
    sessions: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    # The blocker followed the blocked user and the blocked one never followed back.
    ada, grace = await _user(sessions), await _user(sessions)
    await _follow(engine, ada, grace)

    await SqlUserBlockRepository(sessions).block(UserBlock.create(ada.id, grace.id))

    assert await _follows_of(engine, ada) == set()


async def test_tg62_c2_blocking_keeps_the_follows_with_other_users(
    sessions: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    ada, grace, linus = (
        await _user(sessions),
        await _user(sessions),
        await _user(sessions),
    )
    await _follow(engine, ada, grace)
    await _follow(engine, ada, linus)
    await _follow(engine, linus, ada)
    await _follow(engine, linus, grace)

    await SqlUserBlockRepository(sessions).block(UserBlock.create(ada.id, grace.id))

    assert await _follows_of(engine, ada) == {
        (ada.id, linus.id),
        (linus.id, ada.id),
    }
    assert await _follows_of(engine, grace) == {(linus.id, grace.id)}


async def test_tg62_c2_unblocking_does_not_restore_the_follows(
    sessions: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    ada, grace = await _user(sessions), await _user(sessions)
    await _follow(engine, ada, grace)
    await _follow(engine, grace, ada)
    blocks = SqlUserBlockRepository(sessions)
    await blocks.block(UserBlock.create(ada.id, grace.id))

    await blocks.unblock(ada.id, grace.id)

    assert await _follows_of(engine, ada) == set()


async def test_tg62_c2_blocking_without_follows_still_blocks(
    sessions: async_sessionmaker[AsyncSession], engine: AsyncEngine
) -> None:
    ada, grace = await _user(sessions), await _user(sessions)
    blocks = SqlUserBlockRepository(sessions)

    await blocks.block(UserBlock.create(ada.id, grace.id))
    await blocks.block(UserBlock.create(ada.id, grace.id))

    assert await blocks.is_blocked(ada.id, grace.id)
    assert await _follows_of(engine, ada) == set()
