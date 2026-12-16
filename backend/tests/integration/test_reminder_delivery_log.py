"""SqlReminderDeliveryLog against PostgreSQL for real (TG-75, tasca #772: the
log that makes a reminder go out once per user, event and lead time).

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
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.notifications.models import LeadTime
from app.domain.notifications.reminders import DeliveryStatus
from app.infrastructure.notifications.delivery_log import SqlReminderDeliveryLog
from app.infrastructure.persistence.config import DatabaseSettings

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)

COUNT = text(
    "SELECT count(*) FROM event_notification_deliveries"
    " WHERE user_id = :user AND event_id = :event"
)
STATUS = text(
    "SELECT status FROM event_notification_deliveries"
    " WHERE user_id = :user AND event_id = :event AND lead_time = :lead"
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
def log(connection: AsyncConnection) -> SqlReminderDeliveryLog:
    factory = async_sessionmaker(
        bind=connection,
        class_=AsyncSession,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )
    return SqlReminderDeliveryLog(factory)


async def _user(connection: AsyncConnection) -> uuid.UUID:
    result = await connection.execute(
        text("INSERT INTO users (email) VALUES (:email) RETURNING id"),
        {"email": f"{uuid.uuid4().hex}@example.test"},
    )
    user_id: uuid.UUID = result.scalar_one()
    return user_id


async def _event(connection: AsyncConnection) -> uuid.UUID:
    result = await connection.execute(
        text(
            "INSERT INTO astronomical_events"
            " (source, external_id, title, summary, category, starts_at, ends_at)"
            " VALUES ('catalog', :external_id, 'Event', 'Summary', 'lunar',"
            " :starts_at, :starts_at) RETURNING id"
        ),
        {
            "external_id": f"delivery-log-{uuid.uuid4().hex}",
            "starts_at": NOW + timedelta(days=3),
        },
    )
    event_id: uuid.UUID = result.scalar_one()
    return event_id


async def test_tg75_the_first_claim_inserts_and_the_second_does_not(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, event = await _user(connection), await _event(connection)

    first = await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)
    second = await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)

    assert first is True
    assert second is False
    count = await connection.execute(COUNT, {"user": user, "event": event})
    assert count.scalar_one() == 1


async def test_tg75_a_second_claim_keeps_the_first_status(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, event = await _user(connection), await _event(connection)
    await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SKIPPED)

    assert not await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)

    status = await connection.execute(
        STATUS, {"user": user, "event": event, "lead": "1d"}
    )
    assert status.scalar_one() == "skipped"


async def test_tg75_claims_are_independent_per_lead_time_user_and_event(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, other = await _user(connection), await _user(connection)
    event, other_event = await _event(connection), await _event(connection)
    await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)

    assert await log.claim(user, event, LeadTime.ONE_HOUR, DeliveryStatus.SENT)
    assert await log.claim(other, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)
    assert await log.claim(user, other_event, LeadTime.ONE_DAY, DeliveryStatus.SENT)


async def test_tg75_recorded_is_empty_without_claims(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    assert await log.recorded(await _event(connection)) == {}


async def test_tg75_recorded_groups_lead_times_by_user_for_that_event_only(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, other = await _user(connection), await _user(connection)
    event, other_event = await _event(connection), await _event(connection)
    await log.claim(user, event, LeadTime.SEVEN_DAYS, DeliveryStatus.SKIPPED)
    await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)
    await log.claim(other, event, LeadTime.ONE_HOUR, DeliveryStatus.FAILED)
    await log.claim(user, other_event, LeadTime.ONE_HOUR, DeliveryStatus.SENT)

    assert await log.recorded(event) == {
        user: {LeadTime.SEVEN_DAYS, LeadTime.ONE_DAY},
        other: {LeadTime.ONE_HOUR},
    }


async def test_tg75_mark_failed_changes_the_status_to_failed(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, event = await _user(connection), await _event(connection)
    await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)
    await log.claim(user, event, LeadTime.ONE_HOUR, DeliveryStatus.SENT)

    await log.mark_failed(user, event, LeadTime.ONE_DAY)

    failed = await connection.execute(
        STATUS, {"user": user, "event": event, "lead": "1d"}
    )
    untouched = await connection.execute(
        STATUS, {"user": user, "event": event, "lead": "1h"}
    )
    assert failed.scalar_one() == "failed"
    assert untouched.scalar_one() == "sent"


async def test_tg75_mark_failed_without_a_claim_does_nothing(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, event = await _user(connection), await _event(connection)

    await log.mark_failed(user, event, LeadTime.ONE_DAY)

    count = await connection.execute(COUNT, {"user": user, "event": event})
    assert count.scalar_one() == 0


async def test_tg75_deleting_the_user_deletes_their_deliveries(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, event = await _user(connection), await _event(connection)
    await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)

    await connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user})

    count = await connection.execute(COUNT, {"user": user, "event": event})
    assert count.scalar_one() == 0


async def test_tg75_deleting_the_event_deletes_its_deliveries(
    connection: AsyncConnection, log: SqlReminderDeliveryLog
) -> None:
    user, event = await _user(connection), await _event(connection)
    await log.claim(user, event, LeadTime.ONE_DAY, DeliveryStatus.SENT)

    await connection.execute(
        text("DELETE FROM astronomical_events WHERE id = :id"), {"id": event}
    )

    count = await connection.execute(COUNT, {"user": user, "event": event})
    assert count.scalar_one() == 0


async def test_tg75_the_table_rejects_unknown_lead_times_and_statuses(
    connection: AsyncConnection,
) -> None:
    user, event = await _user(connection), await _event(connection)
    insert = text(
        "INSERT INTO event_notification_deliveries"
        " (user_id, event_id, lead_time, status) VALUES (:u, :e, :lead, :status)"
    )

    for lead, status in (("2d", "sent"), ("1d", "pending")):
        savepoint = await connection.begin_nested()
        with pytest.raises(IntegrityError):
            await connection.execute(
                insert, {"u": user, "e": event, "lead": lead, "status": status}
            )
        await savepoint.rollback()
