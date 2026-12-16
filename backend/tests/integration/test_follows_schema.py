"""The ``follows`` table against PostgreSQL for real (TG-62, task #743, ADR-0023).

Criterion 2 (rules, at the database): one row per ordered pair, nobody follows
themselves, both keys cascade, ``id`` and ``created_at`` have defaults and the
both lists of a user can be paged by composite indexes.

Real commits. Each test cleans only its own users, so the database is left as
it was found.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from alembic import command
from app.infrastructure.persistence.config import DatabaseSettings
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "follows-schema"
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM follows WHERE follower_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
        " OR followed_id IN (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
)
INSERT_USER = text("INSERT INTO users (id, email) VALUES (:id, :email)")
INSERT_FOLLOW = text(
    "INSERT INTO follows (follower_id, followed_id) VALUES (:follower, :followed)"
)
COUNT_FOLLOWS = text(
    "SELECT count(*) FROM follows WHERE follower_id IN (:a, :b)"
    " OR followed_id IN (:a, :b)"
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


async def _user(engine: AsyncEngine) -> uuid.UUID:
    user_id = uuid.uuid7()
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    async with engine.begin() as connection:
        await connection.execute(
            INSERT_USER,
            {"id": user_id, "email": f"{unique}@example.test"},
        )
    return user_id


async def _execute(engine: AsyncEngine, statement: object, **params: object) -> None:
    async with engine.begin() as connection:
        await connection.execute(statement, params)  # type: ignore[call-overload]


async def _count(engine: AsyncEngine, a: uuid.UUID, b: uuid.UUID) -> int:
    async with engine.connect() as connection:
        return int(await connection.scalar(COUNT_FOLLOWS, {"a": a, "b": b}) or 0)


async def test_tg62_c2_a_pair_can_be_followed_only_once_but_in_both_directions(
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(engine), await _user(engine)
    await _execute(engine, INSERT_FOLLOW, follower=ada, followed=grace)
    await _execute(engine, INSERT_FOLLOW, follower=grace, followed=ada)

    with pytest.raises(IntegrityError, match="uq_follows"):
        await _execute(engine, INSERT_FOLLOW, follower=ada, followed=grace)

    assert await _count(engine, ada, grace) == 2


async def test_tg62_c2_the_database_rejects_following_oneself(
    engine: AsyncEngine,
) -> None:
    ada = await _user(engine)

    with pytest.raises(IntegrityError, match="ck_follows_not_self"):
        await _execute(engine, INSERT_FOLLOW, follower=ada, followed=ada)


async def test_tg62_c2_the_database_rejects_a_missing_user_on_either_side(
    engine: AsyncEngine,
) -> None:
    ada = await _user(engine)

    with pytest.raises(IntegrityError):
        await _execute(engine, INSERT_FOLLOW, follower=ada, followed=uuid.uuid7())
    with pytest.raises(IntegrityError):
        await _execute(engine, INSERT_FOLLOW, follower=uuid.uuid7(), followed=ada)


async def test_tg62_c2_deleting_the_follower_removes_the_follow(
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(engine), await _user(engine)
    await _execute(engine, INSERT_FOLLOW, follower=ada, followed=grace)

    await _execute(engine, text("DELETE FROM users WHERE id = :id"), id=ada)

    assert await _count(engine, ada, grace) == 0


async def test_tg62_c2_deleting_the_followed_user_removes_the_follow(
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(engine), await _user(engine)
    await _execute(engine, INSERT_FOLLOW, follower=ada, followed=grace)

    await _execute(engine, text("DELETE FROM users WHERE id = :id"), id=grace)

    assert await _count(engine, ada, grace) == 0


async def test_tg62_c2_id_is_a_uuid7_and_created_at_defaults_to_now(
    engine: AsyncEngine,
) -> None:
    ada, grace = await _user(engine), await _user(engine)
    await _execute(engine, INSERT_FOLLOW, follower=ada, followed=grace)

    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text(
                    "SELECT id, created_at, now() - created_at < interval '1 minute'"
                    " FROM follows WHERE follower_id = :ada"
                ),
                {"ada": ada},
            )
        ).one()

    assert row[0].version == 7
    assert row[1].tzinfo is not None
    assert row[2] is True


async def test_tg62_c3_followers_of_a_user_are_found_through_an_index(
    engine: AsyncEngine,
) -> None:
    async with engine.connect() as connection:
        definitions = (
            await connection.scalars(
                text("SELECT indexdef FROM pg_indexes WHERE tablename = 'follows'")
            )
        ).all()

    # Keyset order of each list: owner, then newest first, then id.
    for owner in ("followed_id", "follower_id"):
        expected = f"({owner}, created_at DESC, id DESC)"
        assert any(expected in definition for definition in definitions), expected
