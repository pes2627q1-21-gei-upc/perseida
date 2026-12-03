"""SqlReminderAudience against PostgreSQL/PostGIS for real (TG-75, tasca #772):
who can receive the reminder of an event.

The audience returns every candidate with their preference; the domain decides
what each one wants. Distances are measured by PostGIS on ``geography``; the
points are far from the edge of each radius. Every test runs in a transaction
that is rolled back, and looks only at its own users.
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
from app.domain.events.models import AstronomicalEvent, EventCategory
from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.notifications.reminders import ReminderCandidate
from app.domain.shared.language import Language
from app.domain.shared.location import Location
from app.infrastructure.notifications.reminder_audience import SqlReminderAudience
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)
from app.infrastructure.persistence.config import DatabaseSettings
from tests.factories.events import make_event

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
STARTS_AT = NOW + timedelta(days=1)
# Barcelona, the place of the event in the radius tests.
BARCELONA = Location(latitude=41.3874, longitude=2.1686)
# Great-circle distances from Barcelona: Montserrat ~38 km, Madrid ~505 km.
MONTSERRAT = Location(latitude=41.5934, longitude=1.8378)
MADRID = Location(latitude=40.4168, longitude=-3.7038)

LUNAR = NotificationCategory.LUNAR
SOLAR = NotificationCategory.SOLAR


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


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
def factory(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=connection,
        class_=AsyncSession,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
def audience(factory: async_sessionmaker[AsyncSession]) -> SqlReminderAudience:
    return SqlReminderAudience(factory)


async def _user(
    connection: AsyncConnection,
    *,
    language: str = "ca",
    status: str = "active",
    deleted: bool = False,
    device: bool = True,
) -> uuid.UUID:
    result = await connection.execute(
        text(
            "INSERT INTO users (email, preferred_language, status, deleted_at)"
            " VALUES (:email, :language, :status,"
            " CASE WHEN :deleted THEN now() END) RETURNING id"
        ),
        {
            "email": f"{uuid.uuid4().hex}@example.test",
            "language": language,
            "status": status,
            "deleted": deleted,
        },
    )
    user_id: uuid.UUID = result.scalar_one()
    if device:
        await connection.execute(
            text(
                "INSERT INTO device_registrations (user_id, token, platform)"
                " VALUES (:user, :token, 'android')"
            ),
            {"user": user_id, "token": f"token-{uuid.uuid4().hex}"},
        )
    return user_id


async def _store(
    connection: AsyncConnection,
    location: Location | None = BARCELONA,
    category: EventCategory = EventCategory.LUNAR,
) -> AstronomicalEvent:
    event = make_event(STARTS_AT, location=location, category=category)
    await connection.execute(
        text(
            "INSERT INTO astronomical_events (id, source, external_id, title,"
            " summary, category, starts_at, ends_at, latitude, longitude)"
            " VALUES (:id, 'catalog', :external_id, :title, :summary, :category,"
            " :starts_at, :ends_at, :latitude, :longitude)"
        ),
        {
            "id": event.id,
            "external_id": f"reminder-audience-{event.id}",
            "title": event.title,
            "summary": event.summary,
            "category": event.category.value,
            "starts_at": event.starts_at,
            "ends_at": event.ends_at,
            "latitude": location.latitude if location else None,
            "longitude": location.longitude if location else None,
        },
    )
    return event


async def _subscribe(
    connection: AsyncConnection, user: uuid.UUID, event: AstronomicalEvent
) -> None:
    await connection.execute(
        text(
            "INSERT INTO event_subscriptions (user_id, event_id) VALUES (:user, :event)"
        ),
        {"user": user, "event": event.id},
    )


async def _prefer(
    factory: async_sessionmaker[AsyncSession],
    user: uuid.UUID,
    *,
    categories: list[NotificationCategory] | None = None,
    lead_times: list[LeadTime] | None = None,
    location: Location | None = None,
    radius_km: int | None = None,
) -> NotificationPreference:
    preference = NotificationPreference.create(
        user_id=user,
        categories=[LUNAR] if categories is None else categories,
        lead_times=[LeadTime.ONE_DAY] if lead_times is None else lead_times,
        location=location,
        radius_km=radius_km,
        now=NOW,
    )
    await SqlNotificationPreferenceRepository(factory).save(preference)
    return preference


async def _mine(
    audience: SqlReminderAudience,
    event: AstronomicalEvent,
    *users: uuid.UUID,
) -> dict[uuid.UUID, ReminderCandidate]:
    candidates = await audience.candidates_for(event)
    return {c.user_id: c for c in candidates if c.user_id in users}


async def test_tg75_a_user_without_preference_is_a_candidate_with_no_preference(
    connection: AsyncConnection, audience: SqlReminderAudience
) -> None:
    user = await _user(connection)
    event = await _store(connection)

    found = await _mine(audience, event, user)

    assert found[user] == ReminderCandidate(
        user_id=user, language=Language.CA, subscribed=False, preference=None
    )


async def test_tg75_the_language_is_the_preferred_language_of_the_user(
    connection: AsyncConnection, audience: SqlReminderAudience
) -> None:
    spanish = await _user(connection, language="es")
    english = await _user(connection, language="en")
    event = await _store(connection)

    found = await _mine(audience, event, spanish, english)

    assert found[spanish].language is Language.ES
    assert found[english].language is Language.EN


async def test_tg75_a_matching_preference_is_a_candidate_with_that_preference(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    preference = await _prefer(factory, user, lead_times=[LeadTime.ONE_HOUR])
    event = await _store(connection)

    found = await _mine(audience, event, user)

    assert found[user].preference == preference
    assert found[user].subscribed is False


async def test_tg75_a_preference_of_another_category_is_excluded(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    await _prefer(factory, user, categories=[SOLAR])
    event = await _store(connection, category=EventCategory.LUNAR)

    assert await _mine(audience, event, user) == {}


async def test_tg75_a_preference_with_radius_matches_an_event_inside_it(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    await _prefer(factory, user, location=MONTSERRAT, radius_km=100)
    event = await _store(connection, location=BARCELONA)

    assert user in await _mine(audience, event, user)


async def test_tg75_a_preference_with_radius_excludes_an_event_outside_it(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    await _prefer(factory, user, location=MADRID, radius_km=100)
    event = await _store(connection, location=BARCELONA)

    assert await _mine(audience, event, user) == {}


async def test_tg75_a_preference_without_location_matches_any_event(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    await _prefer(factory, user)
    event = await _store(connection, location=BARCELONA)

    assert user in await _mine(audience, event, user)


async def test_tg75_an_event_without_location_matches_every_preference(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    await _prefer(factory, user, location=MADRID, radius_km=10)
    event = await _store(connection, location=None)

    assert user in await _mine(audience, event, user)


async def test_tg75_a_subscribed_user_is_a_candidate_whatever_the_preference(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    other_category = await _user(connection)
    out_of_radius = await _user(connection)
    no_preference = await _user(connection)
    await _prefer(factory, other_category, categories=[SOLAR])
    await _prefer(factory, out_of_radius, location=MADRID, radius_km=100)
    event = await _store(connection, location=BARCELONA)
    for user in (other_category, out_of_radius, no_preference):
        await _subscribe(connection, user, event)

    found = await _mine(audience, event, other_category, out_of_radius, no_preference)

    assert set(found) == {other_category, out_of_radius, no_preference}
    assert all(c.subscribed for c in found.values())
    assert found[no_preference].preference is None
    assert found[other_category].preference is not None


async def test_tg75_a_user_with_notifications_off_is_still_returned_with_it(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    # The domain (reminder_lead_times) decides that "off" wins; the audience only
    # reports who is subscribed and what they saved.
    user = await _user(connection)
    off = await _prefer(factory, user, categories=[], lead_times=[])
    event = await _store(connection)
    await _subscribe(connection, user, event)

    found = await _mine(audience, event, user)

    assert found[user].preference == off
    assert found[user].subscribed is True


async def test_tg75_each_user_appears_once_with_the_subscribed_flag(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    audience: SqlReminderAudience,
) -> None:
    user = await _user(connection)
    await _prefer(factory, user)
    event = await _store(connection)
    await _subscribe(connection, user, event)

    candidates = await audience.candidates_for(event)

    mine = [c for c in candidates if c.user_id == user]
    assert len(mine) == 1
    assert mine[0].subscribed is True


async def test_tg75_a_subscription_to_another_event_does_not_count(
    connection: AsyncConnection, audience: SqlReminderAudience
) -> None:
    user = await _user(connection)
    event, other = await _store(connection), await _store(connection)
    await _subscribe(connection, user, other)

    found = await _mine(audience, event, user)

    assert found[user].subscribed is False


async def test_tg75_users_who_are_not_active_or_are_deleted_are_excluded(
    connection: AsyncConnection, audience: SqlReminderAudience
) -> None:
    suspended = await _user(connection, status="suspended")
    banned = await _user(connection, status="banned")
    deleted = await _user(connection, deleted=True)
    active = await _user(connection)
    event = await _store(connection)
    for user in (suspended, banned, deleted):
        await _subscribe(connection, user, event)

    found = await _mine(audience, event, suspended, banned, deleted, active)

    assert set(found) == {active}


async def test_tg75_users_without_a_registered_device_are_excluded(
    connection: AsyncConnection, audience: SqlReminderAudience
) -> None:
    without_device = await _user(connection, device=False)
    with_device = await _user(connection)
    event = await _store(connection)
    await _subscribe(connection, without_device, event)

    found = await _mine(audience, event, without_device, with_device)

    assert set(found) == {with_device}


async def test_tg75_a_user_with_several_devices_appears_once(
    connection: AsyncConnection, audience: SqlReminderAudience
) -> None:
    user = await _user(connection)
    await connection.execute(
        text(
            "INSERT INTO device_registrations (user_id, token, platform)"
            " VALUES (:user, :token, 'ios')"
        ),
        {"user": user, "token": f"token-{uuid.uuid4().hex}"},
    )
    event = await _store(connection)

    candidates = await audience.candidates_for(event)

    assert [c.user_id for c in candidates].count(user) == 1
