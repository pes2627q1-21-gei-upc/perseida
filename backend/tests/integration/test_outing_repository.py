"""SqlOutingRepository against a real PostgreSQL (TG-629, task #639)."""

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
from app.domain.outings import models
from app.domain.outings.models import (
    Outing,
    OutingAuthor,
    OutingChanges,
    OutingPlace,
)
from app.domain.shared.location import Location
from app.domain.users.models import User
from app.infrastructure.outings import repository as repository_module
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
def repo(factory: async_sessionmaker[AsyncSession]) -> SqlOutingRepository:
    return SqlOutingRepository(factory)


async def _user(factory: async_sessionmaker[AsyncSession], name: str) -> User:
    sub = f"outing-repo-{uuid.uuid4().hex}"
    user = User.create(
        google_sub=sub,
        email=f"{sub}@example.test",
        display_name=name,
        avatar_url="https://example.test/a.png",
    )
    return await SqlUserRepository(factory).add(user)


def _outing(
    author: User,
    *,
    starts_in: timedelta = timedelta(days=1),
    event_id: uuid.UUID | None = None,
    place: OutingPlace | None = None,
) -> Outing:
    return Outing.create(
        author_id=author.id,
        title="Perseides al Montsec",
        description="Punt de trobada:\npàrquing",
        starts_at=NOW + starts_in,
        ends_at=NOW + starts_in + timedelta(hours=3),
        location=MONTSEC,
        event_id=event_id,
        place=place,
        now=NOW,
    )


async def _event_id(connection: AsyncConnection) -> uuid.UUID:
    result = await connection.execute(
        text(
            "INSERT INTO astronomical_events"
            " (source, external_id, title, summary, category, starts_at, ends_at)"
            " VALUES ('catalog', :external_id, 'Perseides', 'Pluja', 'meteor_shower',"
            " :starts_at, :ends_at) RETURNING id"
        ),
        {
            "external_id": f"outing-repo-{uuid.uuid4().hex}",
            "starts_at": NOW,
            "ends_at": NOW + timedelta(days=3),
        },
    )
    event_id: uuid.UUID = result.scalar_one()
    return event_id


async def test_add_and_get_round_trip_with_the_author(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-629 criteri 2: detall amb l'autora
    anna = await _user(factory, "Anna")
    outing = _outing(anna)

    await repo.add(outing)
    details = await repo.get(outing.id)

    assert details is not None
    assert details.outing == outing
    assert details.author == OutingAuthor(
        id=anna.id, display_name="Anna", avatar_url="https://example.test/a.png"
    )


async def test_add_with_author_participant_stores_both_in_one_go(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-668: l'autora és participant des del començament
    anna = await _user(factory, "Anna")
    outing = _outing(anna)

    await repo.add_with_author_participant(outing)

    assert await repo.get(outing.id) is not None
    participants = SqlOutingParticipantRepository(factory)
    assert await participants.is_participant(anna.id, outing.id)


async def test_add_with_author_participant_keeps_neither_if_the_participant_fails(
    repo: SqlOutingRepository,
    factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Una sola transacció: si no es pot desar la participació, la sortida tampoc.
    anna = await _user(factory, "Anna")
    outing = _outing(anna)

    def _fail(**_: object) -> None:
        raise RuntimeError("the participant could not be stored")

    monkeypatch.setattr(repository_module, "OutingParticipantRow", _fail)
    with pytest.raises(RuntimeError):
        await repo.add_with_author_participant(outing)

    assert await repo.get(outing.id) is None


async def test_get_of_an_unknown_outing_is_none(repo: SqlOutingRepository) -> None:
    assert await repo.get(uuid.uuid7()) is None


async def test_save_stores_the_new_values(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    anna = await _user(factory, "Anna")
    outing = _outing(anna)
    await repo.add(outing)

    updated = outing.update(
        OutingChanges(title="Nou títol", location=Location(latitude=1, longitude=2)),
        now=NOW + timedelta(hours=1),
    )
    await repo.save(updated)
    details = await repo.get(outing.id)

    assert details is not None
    assert details.outing == updated


async def test_delete_removes_the_outing(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    anna = await _user(factory, "Anna")
    outing = _outing(anna)
    await repo.add(outing)

    await repo.delete(outing.id)
    await repo.delete(outing.id)

    assert await repo.get(outing.id) is None


async def test_list_upcoming_sorts_by_start_and_leaves_out_the_past(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-629 criteri 2: sortides futures ordenades per inici
    anna = await _user(factory, "Anna")
    later = _outing(anna, starts_in=timedelta(days=2))
    sooner = _outing(anna, starts_in=timedelta(hours=1))
    started = _outing(anna, starts_in=timedelta(hours=1))
    for outing in (later, sooner, started):
        await repo.add(outing)

    listed = await repo.list_upcoming(
        NOW + timedelta(minutes=30), limit=50, author_id=anna.id
    )
    ids = [details.outing.id for details in listed.outings]

    assert ids.index(sooner.id) < ids.index(later.id)
    assert started.id in ids
    after = await repo.list_upcoming(
        NOW + timedelta(hours=2), limit=50, author_id=anna.id
    )
    assert sooner.id not in [details.outing.id for details in after.outings]


async def test_list_upcoming_filters_by_event_and_by_author(
    repo: SqlOutingRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    anna = await _user(factory, "Anna")
    biel = await _user(factory, "Biel")
    event_id = await _event_id(connection)
    linked = _outing(anna, event_id=event_id)
    of_biel = _outing(biel)
    for outing in (linked, of_biel):
        await repo.add(outing)

    by_event = await repo.list_upcoming(NOW, limit=50, event_id=event_id)
    by_author = await repo.list_upcoming(NOW, limit=50, author_id=biel.id)

    assert [details.outing.id for details in by_event.outings] == [linked.id]
    assert [details.outing.id for details in by_author.outings] == [of_biel.id]
    assert by_author.outings[0].author.display_name == "Biel"


# --- keyset pagination (TG-644) -------------------------------------------------

FAR = timedelta(days=400)
FAR_START = NOW + timedelta(days=399)


def _same_start(author: User, count: int) -> list[Outing]:
    """Outings with the very same ``starts_at``, ordered by id."""
    outings = [_outing(author, starts_in=FAR) for _ in range(count)]
    return sorted(outings, key=lambda outing: outing.id)


async def test_list_upcoming_never_returns_more_than_the_limit(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-644: cap pagina passa de `limit`
    anna = await _user(factory, "Anna")
    for outing in _same_start(anna, 5):
        await repo.add(outing)

    page = await repo.list_upcoming(FAR_START, limit=3, author_id=anna.id)

    assert len(page.outings) == 3
    assert page.next_cursor is not None


async def test_next_cursor_is_the_last_outing_of_the_page(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-644: next_cursor = (starts_at, id) de l'ultim element retornat
    anna = await _user(factory, "Anna")
    for outing in _same_start(anna, 4):
        await repo.add(outing)

    page = await repo.list_upcoming(FAR_START, limit=2, author_id=anna.id)

    last = page.outings[-1].outing
    assert page.next_cursor == models.OutingCursor(starts_at=last.starts_at, id=last.id)


async def test_the_last_page_has_no_next_cursor(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-644: sense mes files, next_cursor es None (tambe amb `limit` files justes)
    anna = await _user(factory, "Anna")
    outings = _same_start(anna, 3)
    for outing in outings:
        await repo.add(outing)

    exact = await repo.list_upcoming(FAR_START, limit=3, author_id=anna.id)
    roomy = await repo.list_upcoming(FAR_START, limit=10, author_id=anna.id)

    assert [d.outing.id for d in exact.outings] == [o.id for o in outings]
    assert exact.next_cursor is None
    assert roomy.next_cursor is None


async def test_the_id_breaks_ties_between_outings_with_the_same_start(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-644: frontera amb starts_at iguals; el cursor continua a l'id seguent
    anna = await _user(factory, "Anna")
    outings = _same_start(anna, 4)
    for outing in outings:
        await repo.add(outing)

    first = await repo.list_upcoming(FAR_START, limit=2, author_id=anna.id)
    second = await repo.list_upcoming(
        FAR_START, limit=2, author_id=anna.id, after=first.next_cursor
    )

    assert [d.outing.id for d in first.outings] == [o.id for o in outings[:2]]
    assert [d.outing.id for d in second.outings] == [o.id for o in outings[2:]]
    assert second.next_cursor is None


async def test_the_cursor_is_exclusive_and_later_starts_follow(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-644: (starts_at, id) > cursor; una sortida posterior continua a la llista
    anna = await _user(factory, "Anna")
    early = _outing(anna, starts_in=FAR)
    late = _outing(anna, starts_in=FAR + timedelta(days=1))
    for outing in (early, late):
        await repo.add(outing)
    cursor = models.OutingCursor(starts_at=early.starts_at, id=early.id)

    page = await repo.list_upcoming(NOW, limit=5, author_id=anna.id, after=cursor)

    assert [d.outing.id for d in page.outings] == [late.id]


async def test_the_cursor_keeps_the_event_and_author_filters(
    repo: SqlOutingRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    # TG-644: filtres mine/event_id combinats amb el cursor
    anna = await _user(factory, "Anna")
    biel = await _user(factory, "Biel")
    event_id = await _event_id(connection)
    linked = [
        _outing(anna, starts_in=FAR + timedelta(days=day), event_id=event_id)
        for day in range(3)
    ]
    noise = [_outing(biel, starts_in=FAR + timedelta(days=day)) for day in range(3)]
    for outing in (*linked, *noise):
        await repo.add(outing)

    first = await repo.list_upcoming(NOW, limit=2, event_id=event_id, author_id=anna.id)
    second = await repo.list_upcoming(
        NOW, limit=2, event_id=event_id, author_id=anna.id, after=first.next_cursor
    )

    ids = [d.outing.id for d in (*first.outings, *second.outings)]
    assert ids == [o.id for o in linked]
    assert second.next_cursor is None


async def test_walking_every_page_returns_each_outing_once(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-644: recorrer totes les pagines dona totes les sortides, sense duplicats
    anna = await _user(factory, "Anna")
    tied = _same_start(anna, 4)
    spread = [_outing(anna, starts_in=FAR + timedelta(days=d)) for d in range(1, 4)]
    for outing in (*tied, *spread):
        await repo.add(outing)

    seen: list[uuid.UUID] = []
    cursor = None
    for _ in range(20):
        page = await repo.list_upcoming(NOW, limit=3, author_id=anna.id, after=cursor)
        assert len(page.outings) <= 3
        seen += [d.outing.id for d in page.outings]
        cursor = page.next_cursor
        if cursor is None:
            break

    assert seen == [o.id for o in (*tied, *spread)]


async def test_an_outing_of_an_unknown_event_is_rejected_by_the_database(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    # La clau forana és la defensa en profunditat del 422 OUTING_EVENT_NOT_FOUND
    anna = await _user(factory, "Anna")

    with pytest.raises(IntegrityError):
        await repo.add(_outing(anna, event_id=uuid.uuid7()))


async def test_outings_never_appear_in_the_astronomical_events(
    repo: SqlOutingRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    # TG-629 criteri 5: les sortides són una taula a part
    anna = await _user(factory, "Anna")
    before = await connection.execute(text("SELECT count(*) FROM astronomical_events"))
    count_before = before.scalar_one()

    await repo.add(_outing(anna))

    after = await connection.execute(text("SELECT count(*) FROM astronomical_events"))
    assert after.scalar_one() == count_before


async def test_outing_server_defaults(
    factory: async_sessionmaker[AsyncSession], connection: AsyncConnection
) -> None:
    # ADR-0023: UUIDv7 i now() per defecte al servidor (seeds, scripts, reparacions)
    anna = await _user(factory, "Anna")

    result = await connection.execute(
        text(
            "INSERT INTO outings"
            " (author_id, title, description, starts_at, ends_at, latitude, longitude)"
            " VALUES (:author_id, 'Perseides', '', :starts_at, :ends_at, 42.05, 0.73)"
            " RETURNING id, created_at, updated_at"
        ),
        {
            "author_id": anna.id,
            "starts_at": NOW + timedelta(days=1),
            "ends_at": NOW + timedelta(days=1, hours=3),
        },
    )
    row = result.one()

    assert row.id.version == 7
    for value in (row.created_at, row.updated_at):
        assert value.tzinfo is not None
        assert abs(datetime.now(UTC) - value) < timedelta(minutes=5)


# TG-661: the place (name and address) the outing meets at, when it is a recommended
# one.
LIBRARY = OutingPlace(
    name="Biblioteca Sant Pau - Santa Creu", address="Carrer del Carme, 47"
)


async def test_the_place_round_trips_and_is_none_when_there_is_not_one(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    anna = await _user(factory, "Anna")
    with_place = _outing(anna, place=LIBRARY)
    without_place = _outing(anna)

    await repo.add(with_place)
    await repo.add(without_place)

    first = await repo.get(with_place.id)
    second = await repo.get(without_place.id)
    assert first is not None
    assert second is not None
    assert first.outing.place == LIBRARY
    assert second.outing.place is None


async def test_save_changes_and_clears_the_place(
    repo: SqlOutingRepository, factory: async_sessionmaker[AsyncSession]
) -> None:
    anna = await _user(factory, "Anna")
    outing = _outing(anna, place=LIBRARY)
    await repo.add(outing)
    cafe = OutingPlace(name="Cafeteria La Pausa", address="Ronda de Sant Antoni, 60")

    await repo.save(outing.update(OutingChanges(place=cafe), now=NOW))
    changed = await repo.get(outing.id)
    await repo.save(outing.update(OutingChanges(place=None), now=NOW))
    cleared = await repo.get(outing.id)

    assert changed is not None
    assert changed.outing.place == cafe
    assert cleared is not None
    assert cleared.outing.place is None


# --- hidden by moderation: TG-740 criteri 3 ------------------------------------


async def _hide(connection: AsyncConnection, outing: Outing) -> None:
    await connection.execute(
        text("UPDATE outings SET hidden_at = now() WHERE id = :id"), {"id": outing.id}
    )


async def test_tg740_a_hidden_outing_is_not_found(
    repo: SqlOutingRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    # Not found for everyone, its author too: the detail, editing, deleting and
    # joining it answer 404.
    anna = await _user(factory, "Anna")
    outing = _outing(anna)
    await repo.add(outing)

    await _hide(connection, outing)

    assert await repo.get(outing.id) is None


async def test_tg740_a_hidden_outing_leaves_the_list(
    repo: SqlOutingRepository,
    factory: async_sessionmaker[AsyncSession],
    connection: AsyncConnection,
) -> None:
    anna = await _user(factory, "Anna")
    hidden = _outing(anna)
    visible = _outing(anna, starts_in=timedelta(days=2))
    for outing in (hidden, visible):
        await repo.add(outing)

    await _hide(connection, hidden)

    listed = await repo.list_upcoming(NOW, limit=50, author_id=anna.id)
    assert [details.outing.id for details in listed.outings] == [visible.id]
