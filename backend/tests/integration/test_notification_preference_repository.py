"""SqlNotificationPreferenceRepository against PostgreSQL/PostGIS for real
(TG-74, tasca 674: persistència de preferències de notificació).

Distances are measured by PostGIS on ``geography``; the points are far from the
edge of each radius. Every test runs in a transaction that is rolled back.
"""

import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.shared.location import Location
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)
from app.infrastructure.persistence.config import DatabaseSettings

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
LATER = NOW + timedelta(hours=3)
# Barcelona, the place of the event in the radius tests.
BARCELONA = Location(latitude=41.3874, longitude=2.1686)
# Great-circle distances from Barcelona: Montserrat ~38 km, Montsec ~150 km,
# Madrid ~505 km.
MONTSERRAT = Location(latitude=41.5934, longitude=1.8378)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)
MADRID = Location(latitude=40.4168, longitude=-3.7038)

LUNAR = NotificationCategory.LUNAR
SOLAR = NotificationCategory.SOLAR
METEOR = NotificationCategory.METEOR_SHOWER
LAUNCH = NotificationCategory.LAUNCH


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture
async def connection() -> AsyncIterator[AsyncConnection]:
    """One connection inside a transaction that is rolled back after the test.

    The table starts empty inside it, so preferences of other tests or seeds do
    not change what a search finds.
    """
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                await connection.execute(text("DELETE FROM notification_preferences"))
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
def repo(connection: AsyncConnection) -> SqlNotificationPreferenceRepository:
    factory = async_sessionmaker(
        bind=connection,
        class_=AsyncSession,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )
    return SqlNotificationPreferenceRepository(factory)


async def _user(connection: AsyncConnection) -> uuid.UUID:
    result = await connection.execute(
        text("INSERT INTO users (email) VALUES (:email) RETURNING id"),
        {"email": f"{uuid.uuid4().hex}@example.test"},
    )
    user_id: uuid.UUID = result.scalar_one()
    return user_id


def _preference(
    user_id: uuid.UUID,
    *,
    categories: list[NotificationCategory] | None = None,
    lead_times: list[LeadTime] | None = None,
    location: Location | None = None,
    radius_km: int | None = None,
) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=user_id,
        categories=[LUNAR, SOLAR] if categories is None else categories,
        lead_times=[LeadTime.ONE_DAY] if lead_times is None else lead_times,
        location=location,
        radius_km=radius_km,
        now=NOW,
    )


async def _save_for_new_user(
    connection: AsyncConnection,
    repo: SqlNotificationPreferenceRepository,
    **values: object,
) -> NotificationPreference:
    preference = _preference(await _user(connection), **values)  # type: ignore[arg-type]
    await repo.save(preference)
    return preference


async def test_tg74_get_returns_none_for_a_user_without_preference(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    assert await repo.get(await _user(connection)) is None


async def test_tg74_save_then_get_roundtrips_every_field(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    saved = await _save_for_new_user(
        connection,
        repo,
        categories=[METEOR, LUNAR],
        lead_times=[LeadTime.SEVEN_DAYS, LeadTime.ONE_HOUR],
        location=MONTSERRAT,
        radius_km=75,
    )

    assert await repo.get(saved.user_id) == saved


async def test_tg74_save_then_get_roundtrips_a_preference_without_location(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    saved = await _save_for_new_user(connection, repo)

    loaded = await repo.get(saved.user_id)

    assert loaded == saved
    assert loaded is not None
    assert loaded.location is None
    assert loaded.radius_km is None


async def test_tg74_save_then_get_roundtrips_empty_categories(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    saved = await _save_for_new_user(connection, repo, categories=[], lead_times=[])

    assert await repo.get(saved.user_id) == saved


async def test_tg74_saving_twice_keeps_one_row_with_the_id_and_created_at(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    first = await _save_for_new_user(
        connection, repo, location=MONTSERRAT, radius_km=50
    )
    second = first.replace(
        categories=[LAUNCH],
        lead_times=[LeadTime.ONE_HOUR, LeadTime.SEVEN_DAYS],
        location=None,
        radius_km=None,
        now=LATER,
    )

    await repo.save(second)

    rows = (
        await connection.execute(
            text("SELECT count(*) FROM notification_preferences WHERE user_id = :u"),
            {"u": first.user_id},
        )
    ).scalar_one()
    loaded = await repo.get(first.user_id)
    assert rows == 1
    assert loaded == second
    assert loaded is not None
    assert loaded.id == first.id
    assert loaded.created_at == first.created_at
    assert loaded.updated_at == LATER


async def test_tg74_a_new_preference_object_for_the_same_user_replaces_the_values(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    # The service always reads first, but the repository must still upsert by
    # user_id when it is given another id: the row keeps its id and created_at.
    first = await _save_for_new_user(connection, repo)
    other = NotificationPreference.create(
        user_id=first.user_id,
        categories=[SOLAR],
        lead_times=[LeadTime.ONE_HOUR],
        location=None,
        radius_km=None,
        now=LATER,
    )

    await repo.save(other)

    loaded = await repo.get(first.user_id)
    assert loaded is not None
    assert loaded.id == first.id
    assert loaded.created_at == first.created_at
    assert loaded.categories == (SOLAR,)
    assert loaded.lead_times == (LeadTime.ONE_HOUR,)


async def test_tg74_the_preferences_of_two_users_are_independent(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    first = await _save_for_new_user(connection, repo, categories=[LUNAR])
    second = await _save_for_new_user(connection, repo, categories=[LAUNCH])

    assert await repo.get(first.user_id) == first
    assert await repo.get(second.user_id) == second


async def test_tg74_list_matching_returns_only_preferences_with_the_category(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    wants = await _save_for_new_user(connection, repo, categories=[LUNAR, SOLAR])
    await _save_for_new_user(connection, repo, categories=[LAUNCH])

    assert await repo.list_matching(SOLAR, None) == [wants]


async def test_tg74_list_matching_never_returns_preferences_without_categories(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    await _save_for_new_user(connection, repo, categories=[], lead_times=[])
    await _save_for_new_user(
        connection,
        repo,
        categories=[],
        lead_times=[],
        location=BARCELONA,
        radius_km=100,
    )

    assert await repo.list_matching(LUNAR, None) == []
    assert await repo.list_matching(LUNAR, BARCELONA) == []


async def test_tg74_list_matching_without_preferences_returns_nothing(
    repo: SqlNotificationPreferenceRepository,
) -> None:
    assert await repo.list_matching(LUNAR, BARCELONA) == []


async def test_tg74_list_matching_includes_a_preference_within_its_radius(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    near = await _save_for_new_user(
        connection, repo, location=MONTSERRAT, radius_km=100
    )

    assert await repo.list_matching(LUNAR, BARCELONA) == [near]


async def test_tg74_list_matching_excludes_a_preference_beyond_its_radius(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    await _save_for_new_user(connection, repo, location=MADRID, radius_km=100)
    await _save_for_new_user(connection, repo, location=MONTSEC, radius_km=100)

    assert await repo.list_matching(LUNAR, BARCELONA) == []


async def test_tg74_list_matching_uses_the_radius_of_each_preference(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    # Same place (Montsec, ~150 km from the event), different radius.
    small = await _save_for_new_user(connection, repo, location=MONTSEC, radius_km=100)
    large = await _save_for_new_user(connection, repo, location=MONTSEC, radius_km=200)

    found = await repo.list_matching(LUNAR, BARCELONA)

    assert found == [large]
    assert small not in found


async def test_tg74_list_matching_filters_two_users_with_different_radii_apart(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    montserrat = await _save_for_new_user(
        connection, repo, location=MONTSERRAT, radius_km=50
    )
    montsec = await _save_for_new_user(
        connection, repo, location=MONTSEC, radius_km=200
    )
    await _save_for_new_user(connection, repo, location=MADRID, radius_km=300)

    found = await repo.list_matching(LUNAR, BARCELONA)

    assert sorted(found, key=lambda p: p.id) == sorted(
        [montserrat, montsec], key=lambda p: p.id
    )


async def test_tg74_an_event_without_location_matches_every_preference(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    anywhere = await _save_for_new_user(connection, repo)
    located = await _save_for_new_user(connection, repo, location=MADRID, radius_km=1)

    found = await repo.list_matching(LUNAR, None)

    assert sorted(found, key=lambda p: p.id) == sorted(
        [anywhere, located], key=lambda p: p.id
    )


async def test_tg74_an_event_without_location_still_filters_by_category(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    await _save_for_new_user(connection, repo, categories=[LAUNCH])

    assert await repo.list_matching(LUNAR, None) == []


async def test_tg74_a_preference_without_location_matches_any_located_event(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    anywhere = await _save_for_new_user(connection, repo)

    assert await repo.list_matching(LUNAR, MADRID) == [anywhere]


async def test_tg74_a_located_event_excludes_preferences_of_other_categories_in_radius(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    await _save_for_new_user(
        connection, repo, categories=[LAUNCH], location=MONTSERRAT, radius_km=100
    )

    assert await repo.list_matching(LUNAR, BARCELONA) == []


async def test_tg74_list_matching_combines_located_and_unlocated_preferences(
    connection: AsyncConnection, repo: SqlNotificationPreferenceRepository
) -> None:
    anywhere = await _save_for_new_user(connection, repo)
    near = await _save_for_new_user(
        connection, repo, location=MONTSERRAT, radius_km=100
    )
    await _save_for_new_user(connection, repo, location=MADRID, radius_km=100)

    found = await repo.list_matching(LUNAR, BARCELONA)

    assert sorted(found, key=lambda p: p.id) == sorted(
        [anywhere, near], key=lambda p: p.id
    )
