import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.domain.events.models import AstronomicalEvent, Location
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.persistence.config import DatabaseSettings
from tests.factories.events import make_draft, make_event

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

DAY = datetime(2026, 11, 17, tzinfo=UTC)
NEXT_DAY = DAY + timedelta(days=1)


@pytest.fixture(scope="module")
def _migrated() -> None:
    # Sync on purpose: env.py runs the migrations with asyncio.run.
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture
async def session_factory(
    _migrated: None,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(DatabaseSettings().database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as session:
            await session.execute(text("TRUNCATE astronomical_events CASCADE"))
            await session.commit()
        yield factory
    finally:
        await engine.dispose()


async def _store(
    session_factory: async_sessionmaker[AsyncSession], *events: AstronomicalEvent
) -> None:
    async with session_factory() as session:
        for event in events:
            location = event.location
            session.add(
                AstronomicalEventRow(
                    id=event.id,
                    source="catalog",
                    external_id=str(event.id),
                    title=event.title,
                    summary=event.summary,
                    category=event.category.value,
                    starts_at=event.starts_at,
                    ends_at=event.ends_at,
                    latitude=None if location is None else location.latitude,
                    longitude=None if location is None else location.longitude,
                    source_url=event.source_url,
                )
            )
        await session.commit()


async def test_tg351_list_between_returns_overlapping_events_by_start(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    ended_before = make_event(DAY - timedelta(hours=20), DAY - timedelta(hours=12))
    spanning = make_event(DAY - timedelta(hours=18), NEXT_DAY + timedelta(hours=6))
    ending_at_midnight = make_event(DAY - timedelta(hours=14), DAY)
    instant_at_midnight = make_event(DAY)
    inside = make_event(DAY + timedelta(hours=20), DAY + timedelta(hours=22))
    starting_next_day = make_event(NEXT_DAY)
    await _store(
        session_factory,
        starting_next_day,
        inside,
        instant_at_midnight,
        ending_at_midnight,
        spanning,
        ended_before,
    )

    events = await SqlEventRepository(session_factory).list_between(DAY, NEXT_DAY)

    assert events == [spanning, ending_at_midnight, instant_at_midnight, inside]


async def test_tg351_list_starting_between_skips_events_already_started(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    now = DAY + timedelta(hours=12)
    end = now + timedelta(days=7)
    already_started = make_event(now - timedelta(hours=2), now + timedelta(hours=2))
    starting_now = make_event(now)
    later = make_event(now + timedelta(days=3))
    starting_at_end = make_event(end)
    await _store(session_factory, starting_at_end, later, starting_now, already_started)

    events = await SqlEventRepository(session_factory).list_starting_between(now, end)

    assert events == [starting_now, later]


async def test_tg351_location_is_read_back_and_may_be_null(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    located = make_event(DAY, location=Location(latitude=28.5618, longitude=-80.577))
    everywhere = make_event(DAY + timedelta(hours=1))
    await _store(session_factory, located, everywhere)

    events = await SqlEventRepository(session_factory).list_between(DAY, NEXT_DAY)

    assert events == [located, everywhere]


async def test_tg50_c4_upsert_inserts_new_events_with_a_uuidv7(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)
    draft = make_draft(DAY + timedelta(hours=10))

    await repository.upsert_many([draft])

    [event] = await repository.list_between(DAY, NEXT_DAY)
    assert event.id.version == 7
    assert event.title == draft.title
    assert event.location == draft.location
    assert event.source_url == draft.source_url


async def test_tg50_c4_fetching_an_event_again_updates_it_and_keeps_its_id(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)
    await repository.upsert_many([make_draft(DAY + timedelta(hours=10))])
    [before] = await repository.list_between(DAY, NEXT_DAY)

    rescheduled = make_draft(DAY + timedelta(hours=14), title="Falcon 9 | Delayed")
    await repository.upsert_many([rescheduled])

    [after] = await repository.list_between(DAY, NEXT_DAY)
    assert after.id == before.id
    assert after.title == "Falcon 9 | Delayed"
    assert after.starts_at == rescheduled.starts_at


async def test_tg50_c4_upsert_with_nothing_does_nothing(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)

    await repository.upsert_many([])

    assert await repository.list_between(DAY, NEXT_DAY) == []


async def test_tg55_c2_technical_data_is_stored_and_read_back_as_jsonb(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)
    data = {"rocket_name": "Falcon 9", "orbit": None, "pad_name": "SLC-40"}
    await repository.upsert_many(
        [
            make_draft(DAY + timedelta(hours=10), technical_data=data),
            make_draft(DAY + timedelta(hours=11), external_id="launch-2"),
        ]
    )

    with_data, without_data = await repository.list_between(DAY, NEXT_DAY)

    assert with_data.technical_data == data
    assert without_data.technical_data is None
    async with session_factory() as session:
        kind = await session.scalar(
            text(
                "SELECT jsonb_typeof(technical_data) FROM astronomical_events"
                " WHERE external_id = 'launch-1'"
            )
        )
        is_sql_null = await session.scalar(
            text(
                "SELECT technical_data IS NULL FROM astronomical_events"
                " WHERE external_id = 'launch-2'"
            )
        )
    assert kind == "object"
    assert is_sql_null is True


async def test_tg55_c2_get_returns_the_technical_data(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)
    data = {"rocket_name": "Falcon 9"}
    await repository.upsert_many(
        [make_draft(DAY + timedelta(hours=10), technical_data=data)]
    )
    [stored] = await repository.list_between(DAY, NEXT_DAY)

    event = await repository.get(stored.id)

    assert event is not None
    assert event.technical_data == data


async def test_tg55_c2_fetching_an_event_again_updates_its_technical_data(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)
    start = DAY + timedelta(hours=10)
    await repository.upsert_many([make_draft(start, technical_data={"status": "Go"})])
    [before] = await repository.list_between(DAY, NEXT_DAY)

    await repository.upsert_many(
        [make_draft(start, technical_data={"status": "Launch Successful"})]
    )
    [after] = await repository.list_between(DAY, NEXT_DAY)
    assert after.id == before.id
    assert after.technical_data == {"status": "Launch Successful"}

    await repository.upsert_many([make_draft(start)])
    [cleared] = await repository.list_between(DAY, NEXT_DAY)
    assert cleared.technical_data is None


async def test_tg50_c7_exists_tells_stored_events_apart(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    stored = make_event(DAY)
    await _store(session_factory, stored)
    repository = SqlEventRepository(session_factory)

    assert await repository.exists(stored.id) is True
    assert await repository.exists(uuid.uuid7()) is False


async def test_tg53_c5_get_returns_the_stored_event_or_none(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    stored = make_event(
        DAY, DAY + timedelta(hours=2), Location(latitude=41.4, longitude=2.2)
    )
    await _store(session_factory, stored, make_event(DAY + timedelta(hours=1)))
    repository = SqlEventRepository(session_factory)

    assert await repository.get(stored.id) == stored
    assert await repository.get(uuid.uuid7()) is None


async def test_tg50_c4_a_batch_with_a_repeated_event_keeps_the_last_one(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    repository = SqlEventRepository(session_factory)
    first = make_draft(DAY + timedelta(hours=10), title="First")
    last = make_draft(DAY + timedelta(hours=11), title="Last")

    await repository.upsert_many([first, last])

    [event] = await repository.list_between(DAY, NEXT_DAY)
    assert event.title == "Last"
