"""The reminders job end to end against PostgreSQL for real (TG-75, tasca #774):
SqlReminderAudience, SqlReminderDeliveryLog, SqlDeviceRegistry and the real
EventService over SqlEventRepository; FCM is ``FakePushSender``. The clock is far
in the future so no stored event but ours starts in the next seven days.

Every test runs in a transaction that is rolled back.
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
from app.application.devices.device_service import PushService
from app.application.events.event_service import EventService
from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from app.domain.events.models import AstronomicalEvent
from app.domain.notifications.models import LeadTime
from app.domain.notifications.reminders import build_reminder
from app.domain.shared.language import Language
from app.infrastructure.devices.repository import SqlDeviceRegistry
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.notifications.delivery_log import SqlReminderDeliveryLog
from app.infrastructure.notifications.reminder_audience import SqlReminderAudience
from app.infrastructure.persistence.config import DatabaseSettings
from tests.factories.events import make_event
from tests.fakes.cache import FakeCache
from tests.fakes.devices import FakePushSender

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2031, 3, 1, 9, 0, tzinfo=UTC)
DELIVERIES = text(
    "SELECT user_id, lead_time, status FROM event_notification_deliveries"
    " WHERE event_id = :event"
)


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
def sender() -> FakePushSender:
    return FakePushSender()


@pytest.fixture
def job(
    factory: async_sessionmaker[AsyncSession], sender: FakePushSender
) -> EventNotificationService:
    repository = SqlEventRepository(factory)
    return EventNotificationService(
        events=EventService(repository, [], FakeCache(), now=lambda: NOW),
        audience=SqlReminderAudience(factory),
        log=SqlReminderDeliveryLog(factory),
        push=PushService(SqlDeviceRegistry(factory), sender),
        now=lambda: NOW,
        event_repository=repository,
    )


async def _user(
    connection: AsyncConnection, *, status: str = "active", language: str = "ca"
) -> tuple[uuid.UUID, str]:
    result = await connection.execute(
        text(
            "INSERT INTO users (email, preferred_language, status)"
            " VALUES (:email, :language, :status) RETURNING id"
        ),
        {
            "email": f"{uuid.uuid4().hex}@example.test",
            "language": language,
            "status": status,
        },
    )
    user_id: uuid.UUID = result.scalar_one()
    token = f"token-{uuid.uuid4().hex}"
    await connection.execute(
        text(
            "INSERT INTO device_registrations (user_id, token, platform)"
            " VALUES (:user, :token, 'android')"
        ),
        {"user": user_id, "token": token},
    )
    return user_id, token


async def _event_in_23_hours(connection: AsyncConnection) -> AstronomicalEvent:
    event = make_event(NOW + timedelta(hours=23))
    await connection.execute(
        text(
            "INSERT INTO astronomical_events (id, source, external_id, title,"
            " summary, category, starts_at, ends_at)"
            " VALUES (:id, 'catalog', :external_id, :title, :summary, :category,"
            " :starts_at, :ends_at)"
        ),
        {
            "id": event.id,
            "external_id": f"reminder-job-{event.id}",
            "title": event.title,
            "summary": event.summary,
            "category": event.category.value,
            "starts_at": event.starts_at,
            "ends_at": event.ends_at,
        },
    )
    return event


async def test_tg75_the_job_sends_one_push_and_a_second_run_repeats_nothing(
    connection: AsyncConnection,
    job: EventNotificationService,
    sender: FakePushSender,
) -> None:
    user_id, token = await _user(connection)
    event = await _event_in_23_hours(connection)

    first = await job.run()
    second = await job.run()

    assert first.sent == 1
    assert first.errors == 0
    assert second.sent == 0
    assert sender.calls == [
        ([token], build_reminder(event, LeadTime.ONE_DAY, Language.CA))
    ]
    rows = (await connection.execute(DELIVERIES, {"event": event.id})).all()
    assert [(r.user_id, r.lead_time, r.status) for r in rows] == [
        (user_id, "1d", "sent")
    ]


async def test_tg75_a_suspended_user_gets_nothing(
    connection: AsyncConnection,
    job: EventNotificationService,
    sender: FakePushSender,
) -> None:
    await _user(connection, status="suspended")
    event = await _event_in_23_hours(connection)

    summary = await job.run()

    assert summary.sent == 0
    assert sender.calls == []
    assert (await connection.execute(DELIVERIES, {"event": event.id})).all() == []
