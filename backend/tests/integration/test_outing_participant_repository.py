"""SqlOutingParticipantRepository against a real PostgreSQL (TG-668, PR 3)."""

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
from app.domain.outings.models import Outing
from app.domain.shared.location import Location
from app.domain.users.models import User
from app.infrastructure.outings.participant_repository import (
    SqlOutingParticipantRepository,
)
from app.infrastructure.outings.repository import SqlOutingRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 11, 17, 10, 0, tzinfo=UTC)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)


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
    """One connection inside a transaction that is rolled back after the test."""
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
def factory(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=connection,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
def repo(
    factory: async_sessionmaker[AsyncSession],
) -> SqlOutingParticipantRepository:
    return SqlOutingParticipantRepository(factory)


async def _user(factory: async_sessionmaker[AsyncSession], name: str) -> User:
    sub = f"outing-part-{uuid.uuid4().hex}"
    user = User.create(
        google_sub=sub,
        email=f"{sub}@example.test",
        display_name=name,
        avatar_url=None,
    )
    return await SqlUserRepository(factory).add(user)


async def _outing(factory: async_sessionmaker[AsyncSession], author: User) -> Outing:
    outing = Outing.create(
        author_id=author.id,
        title="Perseides al Montsec",
        description="",
        starts_at=NOW + timedelta(days=1),
        ends_at=NOW + timedelta(days=1, hours=3),
        location=MONTSEC,
        event_id=None,
        now=NOW,
    )
    await SqlOutingRepository(factory).add(outing)
    return outing


async def test_add_stores_the_participant_and_says_it_is_new(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    anna = await _user(factory, "Anna")
    biel = await _user(factory, "Biel")
    outing = await _outing(factory, anna)

    created = await repo.add(biel.id, outing.id, NOW)

    assert created is True
    assert await repo.is_participant(biel.id, outing.id)
    stored = await connection.execute(
        text(
            "SELECT joined_at FROM outing_participants"
            " WHERE outing_id = :outing AND user_id = :user"
        ),
        {"outing": outing.id, "user": biel.id},
    )
    assert stored.scalar_one() == NOW


async def test_add_twice_keeps_the_first_join(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    anna = await _user(factory, "Anna")
    outing = await _outing(factory, anna)
    await repo.add(anna.id, outing.id, NOW)

    created = await repo.add(anna.id, outing.id, NOW + timedelta(hours=1))

    assert created is False
    stored = await connection.execute(
        text(
            "SELECT joined_at FROM outing_participants"
            " WHERE outing_id = :outing AND user_id = :user"
        ),
        {"outing": outing.id, "user": anna.id},
    )
    assert stored.scalar_one() == NOW


async def test_is_participant_is_false_for_someone_who_never_joined(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
) -> None:
    anna = await _user(factory, "Anna")
    biel = await _user(factory, "Biel")
    outing = await _outing(factory, anna)

    assert not await repo.is_participant(biel.id, outing.id)
    assert not await repo.is_participant(biel.id, uuid.uuid7())


async def test_remove_is_idempotent_and_only_touches_that_user(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
) -> None:
    anna = await _user(factory, "Anna")
    biel = await _user(factory, "Biel")
    outing = await _outing(factory, anna)
    await repo.add(anna.id, outing.id, NOW)
    await repo.add(biel.id, outing.id, NOW)

    await repo.remove(biel.id, outing.id)
    await repo.remove(biel.id, outing.id)

    assert not await repo.is_participant(biel.id, outing.id)
    assert await repo.is_participant(anna.id, outing.id)


async def test_participating_returns_the_outings_of_the_list_the_user_joined(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
) -> None:
    anna = await _user(factory, "Anna")
    biel = await _user(factory, "Biel")
    joined = await _outing(factory, anna)
    not_joined = await _outing(factory, anna)
    await repo.add(biel.id, joined.id, NOW)
    await repo.add(anna.id, not_joined.id, NOW)

    result = await repo.participating(biel.id, [joined.id, not_joined.id])

    assert result == {joined.id}
    assert await repo.participating(biel.id, []) == set()


async def test_deleting_the_outing_deletes_its_participants(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
) -> None:
    anna = await _user(factory, "Anna")
    outing = await _outing(factory, anna)
    await repo.add(anna.id, outing.id, NOW)

    await SqlOutingRepository(factory).delete(outing.id)

    assert not await repo.is_participant(anna.id, outing.id)


async def test_an_unknown_outing_is_rejected_by_the_database(
    repo: SqlOutingParticipantRepository,
    factory: async_sessionmaker[AsyncSession],
) -> None:
    anna = await _user(factory, "Anna")

    with pytest.raises(IntegrityError):
        await repo.add(anna.id, uuid.uuid7(), NOW)
