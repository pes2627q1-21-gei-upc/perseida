"""SqlOutingRepository against PostgreSQL for real (TG-66, tasca 787): the
conditional UPDATE and DELETE of last-write-wins and the UNIQUE (author_id,
client_id) of an idempotent create, also under a race.

Real commits (the races need two sessions). Each test removes only its own
users and their outings (the participants go with them, ON DELETE CASCADE).
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import TextClause, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.models import Outing, OutingChanges
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.location import Location
from app.domain.users.models import User
from app.infrastructure.outings.repository import SqlOutingRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "outing-lww"
NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)
# Outings first: their author is RESTRICT.
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM outings WHERE author_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
)
COUNT_OF_CLIENT_ID = text("SELECT count(*) FROM outings WHERE client_id = :client_id")
COUNT_OF_PARTICIPANTS = text(
    "SELECT count(*) FROM outing_participants WHERE outing_id IN"
    " (SELECT id FROM outings WHERE client_id = :client_id)"
)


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
def repo(sessions: async_sessionmaker[AsyncSession]) -> SqlOutingRepository:
    return SqlOutingRepository(sessions)


async def _author_id(sessions: async_sessionmaker[AsyncSession]) -> uuid.UUID:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    user = await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )
    return user.id


def _outing(author_id: uuid.UUID, client_id: uuid.UUID | None = None) -> Outing:
    return Outing.create(
        author_id=author_id,
        title="Perseides al Montsec",
        description="",
        starts_at=NOW + timedelta(days=1),
        ends_at=NOW + timedelta(days=1, hours=3),
        location=MONTSEC,
        event_id=None,
        now=NOW,
        client_id=client_id,
    )


def _edit(outing: Outing, title: str, at: datetime) -> Outing:
    return outing.update(OutingChanges(title=title), now=at)


@pytest.fixture
async def stored(
    repo: SqlOutingRepository, sessions: async_sessionmaker[AsyncSession]
) -> Outing:
    outing = _outing(await _author_id(sessions))
    await repo.add_with_author_participant(outing)
    return outing


async def _count(engine: AsyncEngine, query: TextClause, client_id: uuid.UUID) -> int:
    async with engine.connect() as connection:
        result = await connection.execute(query, {"client_id": client_id})
        return int(result.scalar_one())


async def _title(repo: SqlOutingRepository, outing_id: uuid.UUID) -> str:
    details = await repo.get(outing_id)
    assert details is not None
    return details.outing.title


# --- conditional UPDATE ---------------------------------------------------------


@pytest.mark.parametrize(
    "delay", [timedelta(minutes=1), timedelta(0)], ids=["newer", "tie"]
)
async def test_tg66_a_save_not_older_than_the_stored_outing_is_applied(
    repo: SqlOutingRepository, stored: Outing, delay: timedelta
) -> None:
    await repo.save(_edit(stored, "Nou títol", NOW + delay))

    details = await repo.get(stored.id)
    assert details is not None
    assert details.outing.title == "Nou títol"
    assert details.outing.updated_at == NOW + delay


async def test_tg66_a_save_older_than_the_stored_outing_is_stale(
    repo: SqlOutingRepository, stored: Outing
) -> None:
    await repo.save(_edit(stored, "Títol nou", NOW + timedelta(minutes=5)))
    current = await repo.get(stored.id)

    with pytest.raises(StaleWriteError) as error:
        await repo.save(_edit(stored, "Títol antic", NOW + timedelta(minutes=1)))

    assert error.value.code == "STALE_WRITE"
    assert error.value.current == current
    assert await repo.get(stored.id) == current


async def test_tg66_a_save_of_a_missing_outing_is_not_found(
    repo: SqlOutingRepository, stored: Outing
) -> None:
    await repo.delete(stored.id, at=NOW)

    with pytest.raises(NotFoundError) as error:
        await repo.save(_edit(stored, "Massa tard", NOW + timedelta(minutes=1)))

    assert error.value.code == OUTING_NOT_FOUND


# --- conditional DELETE ---------------------------------------------------------


@pytest.mark.parametrize(
    "delay", [timedelta(minutes=1), timedelta(0)], ids=["newer", "tie"]
)
async def test_tg66_a_delete_not_older_than_the_stored_outing_removes_it(
    repo: SqlOutingRepository, stored: Outing, delay: timedelta
) -> None:
    await repo.delete(stored.id, at=NOW + delay)

    assert await repo.get(stored.id) is None


async def test_tg66_a_delete_older_than_the_stored_outing_is_stale(
    repo: SqlOutingRepository, stored: Outing
) -> None:
    await repo.save(_edit(stored, "Editat després", NOW + timedelta(minutes=5)))
    current = await repo.get(stored.id)

    with pytest.raises(StaleWriteError) as error:
        await repo.delete(stored.id, at=NOW + timedelta(minutes=1))

    assert error.value.current == current
    assert await repo.get(stored.id) == current


async def test_tg66_a_delete_of_a_missing_outing_is_not_found(
    repo: SqlOutingRepository,
) -> None:
    with pytest.raises(NotFoundError) as error:
        await repo.delete(uuid.uuid7(), at=NOW)

    assert error.value.code == OUTING_NOT_FOUND


# --- races ----------------------------------------------------------------------


@pytest.mark.parametrize("newest_first", [True, False], ids=["newest", "oldest"])
async def test_tg66_of_two_concurrent_saves_the_newest_wins(
    repo: SqlOutingRepository, stored: Outing, newest_first: bool
) -> None:
    # La condició és dins l'UPDATE: sigui quin sigui l'ordre d'arribada, l'edició
    # més nova queda desada i l'antiga, si arriba després, és STALE_WRITE.
    newest = _edit(stored, "La més nova", NOW + timedelta(minutes=2))
    oldest = _edit(stored, "La més antiga", NOW + timedelta(minutes=1))
    writes = [newest, oldest] if newest_first else [oldest, newest]

    results = await asyncio.gather(
        *(repo.save(write) for write in writes), return_exceptions=True
    )

    assert all(
        result is None or isinstance(result, StaleWriteError) for result in results
    ), results
    assert await _title(repo, stored.id) == "La més nova"


async def test_tg66_an_old_save_after_a_newer_one_is_stale(
    repo: SqlOutingRepository, stored: Outing
) -> None:
    await repo.save(_edit(stored, "La més nova", NOW + timedelta(minutes=2)))

    with pytest.raises(StaleWriteError):
        await repo.save(_edit(stored, "La més antiga", NOW + timedelta(minutes=1)))

    assert await _title(repo, stored.id) == "La més nova"


# --- client_id ------------------------------------------------------------------


async def test_tg66_two_concurrent_creates_with_the_same_client_id_store_one_outing(
    repo: SqlOutingRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    author_id = await _author_id(sessions)
    client_id = uuid.uuid4()
    one, two = _outing(author_id, client_id), _outing(author_id, client_id)

    results = await asyncio.gather(
        repo.add_with_author_participant(one), repo.add_with_author_participant(two)
    )

    assert results[0].id == results[1].id
    assert results[0].id in {one.id, two.id}
    assert await _count(engine, COUNT_OF_CLIENT_ID, client_id) == 1
    assert await _count(engine, COUNT_OF_PARTICIPANTS, client_id) == 1


async def test_tg66_a_repeated_create_returns_the_stored_outing(
    repo: SqlOutingRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    author_id = await _author_id(sessions)
    client_id = uuid.uuid4()
    first = await repo.add_with_author_participant(_outing(author_id, client_id))

    again = await repo.add_with_author_participant(_outing(author_id, client_id))

    assert again.id == first.id
    assert await _count(engine, COUNT_OF_CLIENT_ID, client_id) == 1
    assert await _count(engine, COUNT_OF_PARTICIPANTS, client_id) == 1


async def test_tg66_find_by_client_id_returns_the_outing_of_its_author(
    repo: SqlOutingRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    author_id = await _author_id(sessions)
    other_id = await _author_id(sessions)
    client_id = uuid.uuid4()
    outing = _outing(author_id, client_id)
    await repo.add_with_author_participant(outing)

    found = await repo.find_by_client_id(author_id, client_id)

    assert found is not None
    assert found.outing.id == outing.id
    assert await repo.find_by_client_id(other_id, client_id) is None


async def test_tg66_the_client_id_of_another_author_does_not_collide(
    repo: SqlOutingRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    client_id = uuid.uuid4()

    mine = await repo.add_with_author_participant(
        _outing(await _author_id(sessions), client_id)
    )
    theirs = await repo.add_with_author_participant(
        _outing(await _author_id(sessions), client_id)
    )

    assert mine.id != theirs.id
    assert await _count(engine, COUNT_OF_CLIENT_ID, client_id) == 2
