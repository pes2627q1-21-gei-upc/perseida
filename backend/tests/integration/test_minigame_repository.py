"""SqlChallengeRepository and SqlChallengeAudience on PostgreSQL (TG-97).

Everything runs inside one transaction that is rolled back, so the database is
left as it was found.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.minigame.models import ROUND_SIZE, Challenge, Play
from app.domain.minigame.ports import MinigameStats
from app.infrastructure.minigame.audience import SqlChallengeAudience
from app.infrastructure.minigame.bank import JsonMinigameQuestionBank
from app.infrastructure.minigame.repository import SqlChallengeRepository
from app.infrastructure.persistence.config import DatabaseSettings
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

AT = datetime(2026, 12, 4, 18, 0, tzinfo=UTC)
PREFIX = "minigame-repo"
ROUND = tuple(list(JsonMinigameQuestionBank.load().topics())[:ROUND_SIZE])

INSERT_USER = text("INSERT INTO users (email) VALUES (:email) RETURNING id")
INSERT_CONVERSATION = text(
    "INSERT INTO direct_conversations (user_a_id, user_b_id)"
    " VALUES (:user_a_id, :user_b_id)"
)
INSERT_BLOCK = text(
    "INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (:blocker, :blocked)"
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
async def connection() -> AsyncIterator[AsyncConnection]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
def sessions(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=connection,
        class_=AsyncSession,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
def repo(sessions: async_sessionmaker[AsyncSession]) -> SqlChallengeRepository:
    return SqlChallengeRepository(sessions)


async def _user(connection: AsyncConnection) -> uuid.UUID:
    result = await connection.execute(
        INSERT_USER, {"email": f"{PREFIX}-{uuid.uuid4().hex}@example.test"}
    )
    created: uuid.UUID = result.scalar_one()
    return created


async def _challenge(
    repo: SqlChallengeRepository, challenger: uuid.UUID, opponent: uuid.UUID
) -> Challenge:
    challenge = Challenge.create(
        challenge_id=uuid.uuid7(),
        challenger_id=challenger,
        opponent_id=opponent,
        question_ids=ROUND,
        at=AT,
    )
    await repo.add(challenge)
    return challenge


def _finished(user_id: uuid.UUID, score: int) -> Play:
    return Play(
        user_id=user_id,
        started_at=AT,
        untimed=False,
        answers=(1,) * score + (None,) * (ROUND_SIZE - score),
        score=score,
        finished_at=AT + timedelta(seconds=40),
    )


async def _play(
    repo: SqlChallengeRepository,
    challenge: Challenge,
    user_id: uuid.UUID,
    score: int,
    *,
    record_beaten: bool = False,
) -> None:
    await repo.start_play(
        challenge.id, Play(user_id=user_id, started_at=AT, untimed=False)
    )
    assert await repo.finish_play(
        challenge.id, _finished(user_id, score), record_beaten=record_beaten
    )


async def test_a_challenge_is_stored_with_its_round_and_no_plays(
    connection: AsyncConnection, repo: SqlChallengeRepository
) -> None:
    ana, bru = await _user(connection), await _user(connection)

    challenge = await _challenge(repo, ana, bru)

    assert await repo.get(challenge.id) == challenge
    assert await repo.get(uuid.uuid7()) is None


async def test_c2_a_started_play_keeps_the_first_start(
    connection: AsyncConnection, repo: SqlChallengeRepository
) -> None:
    ana, bru = await _user(connection), await _user(connection)
    challenge = await _challenge(repo, ana, bru)
    first = Play(user_id=bru, started_at=AT, untimed=True)

    stored = await repo.start_play(challenge.id, first)
    again = await repo.start_play(
        challenge.id,
        Play(user_id=bru, started_at=AT + timedelta(minutes=1), untimed=False),
    )

    assert stored == first
    assert again == first
    reloaded = await repo.get(challenge.id)
    assert reloaded is not None
    assert reloaded.plays == (first,)


async def test_c2_the_answers_are_stored_once(
    connection: AsyncConnection, repo: SqlChallengeRepository
) -> None:
    ana, bru = await _user(connection), await _user(connection)
    challenge = await _challenge(repo, ana, bru)
    await repo.start_play(challenge.id, Play(user_id=bru, started_at=AT, untimed=False))
    finished = _finished(bru, 6)

    first = await repo.finish_play(challenge.id, finished, record_beaten=False)
    second = await repo.finish_play(challenge.id, _finished(bru, 9), record_beaten=True)

    assert first and not second
    reloaded = await repo.get(challenge.id)
    assert reloaded is not None
    assert reloaded.play_of(bru) == finished


async def test_answers_of_a_play_that_was_not_started_are_not_stored(
    connection: AsyncConnection, repo: SqlChallengeRepository
) -> None:
    ana, bru = await _user(connection), await _user(connection)
    challenge = await _challenge(repo, ana, bru)

    assert not await repo.finish_play(
        challenge.id, _finished(bru, 6), record_beaten=False
    )


async def test_c3_c4_c5_the_totals_of_a_user(
    connection: AsyncConnection, repo: SqlChallengeRepository
) -> None:
    ana, bru = await _user(connection), await _user(connection)
    won = await _challenge(repo, ana, bru)
    lost = await _challenge(repo, ana, bru)
    draw = await _challenge(repo, bru, ana)
    waiting = await _challenge(repo, ana, bru)
    await _play(repo, won, ana, 8)
    await _play(repo, won, bru, 5)
    await _play(repo, lost, ana, 3)
    await _play(repo, lost, bru, 9, record_beaten=True)
    await _play(repo, draw, ana, 6)
    await _play(repo, draw, bru, 6)
    await _play(repo, waiting, ana, 10, record_beaten=True)
    # A round given but not answered does not count.
    unanswered = await _challenge(repo, ana, bru)
    await repo.start_play(
        unanswered.id, Play(user_id=ana, started_at=AT, untimed=False)
    )

    assert await repo.stats(ana) == MinigameStats(
        played=4, won=1, records_beaten=1, challenges_sent=4, best_score=10
    )
    assert await repo.stats(bru) == MinigameStats(
        played=3, won=1, records_beaten=1, challenges_sent=1, best_score=9
    )


async def test_c4_a_user_who_never_played_has_no_record(
    connection: AsyncConnection, repo: SqlChallengeRepository
) -> None:
    assert await repo.stats(await _user(connection)) == MinigameStats()


async def test_the_database_rejects_a_challenge_to_oneself(
    connection: AsyncConnection, sessions: async_sessionmaker[AsyncSession]
) -> None:
    ana = await _user(connection)
    challenge = Challenge(
        id=uuid.uuid7(),
        challenger_id=ana,
        opponent_id=ana,
        question_ids=ROUND,
        created_at=AT,
    )

    with pytest.raises(IntegrityError):
        await SqlChallengeRepository(sessions).add(challenge)


async def test_c1_only_users_with_a_conversation_and_no_block_can_be_challenged(
    connection: AsyncConnection, sessions: async_sessionmaker[AsyncSession]
) -> None:
    users = [await _user(connection) for _ in range(3)]
    ana, bru, cai = users
    user_a, user_b = sorted((ana, bru))
    await connection.execute(
        INSERT_CONVERSATION, {"user_a_id": user_a, "user_b_id": user_b}
    )
    audience = SqlChallengeAudience(sessions)

    assert await audience.can_challenge(ana, bru)
    assert await audience.can_challenge(bru, ana)
    assert not await audience.can_challenge(ana, cai)

    await connection.execute(INSERT_BLOCK, {"blocker": bru, "blocked": ana})

    assert not await audience.can_challenge(ana, bru)
    assert not await audience.can_challenge(bru, ana)
