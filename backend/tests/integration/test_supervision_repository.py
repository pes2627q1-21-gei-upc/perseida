"""SqlSupervisionRepository against PostgreSQL for real (TG-79 criteris 2, 3 i 4).

Everything runs inside one transaction that is rolled back, so the database is
left as it was found. The metrics are compared before and after inserting known
rows: the database of the worker may already hold rows of other tests.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import TextClause, text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.domain.supervision.models import EventFilter, EventPosition, UsageMetrics
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.supervision.repository import SqlSupervisionRepository
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
PREFIX = "supervision-repo"
# Far from any other test's events, so the date filter isolates these.
MARCH_2031 = datetime(2031, 3, 1, 21, 0, tzinfo=UTC)

INSERT_USER = text(
    "INSERT INTO users (email, status, created_at, last_login_at, deleted_at)"
    " VALUES (:email, :status, :created_at, :last_login_at, :deleted_at)"
    " RETURNING id"
)
INSERT_STREAK = text(
    "INSERT INTO daily_streaks (user_id, current_count, last_activity_date)"
    " VALUES (:user_id, 1, :day)"
)
INSERT_EVENT = text(
    "INSERT INTO astronomical_events"
    " (source, external_id, title, summary, category, starts_at, ends_at)"
    " VALUES ('catalog', :external_id, :title, 'Resum', :category, :starts_at,"
    " :starts_at) RETURNING id"
)
INSERT_SUBSCRIPTION = text(
    "INSERT INTO event_subscriptions (user_id, event_id, created_at)"
    " VALUES (:user_id, :event_id, :created_at)"
)
INSERT_OUTING = text(
    "INSERT INTO outings (author_id, event_id, title, description, starts_at,"
    " ends_at, latitude, longitude, created_at)"
    " VALUES (:author_id, :event_id, 'Sortida', '', :created_at, :created_at,"
    " 41.4, 2.2, :created_at)"
)
INSERT_ROOM = text(
    "INSERT INTO event_chat_rooms (event_id) VALUES (:event_id) RETURNING id"
)
INSERT_ROOM_MESSAGE = text(
    "INSERT INTO chat_messages (room_id, author_id, text, sent_at, client_message_id)"
    " VALUES (:room_id, :author_id, 'Hola', :sent_at, :client_message_id)"
)
INSERT_CONVERSATION = text(
    "INSERT INTO direct_conversations (user_a_id, user_b_id)"
    " VALUES (:user_a_id, :user_b_id) RETURNING id"
)
INSERT_DIRECT_MESSAGE = text(
    "INSERT INTO direct_messages"
    " (conversation_id, sender_id, text, sent_at, client_message_id)"
    " VALUES (:conversation_id, :sender_id, 'Hola', :sent_at, :client_message_id)"
)
INSERT_POST = text(
    "INSERT INTO posts (event_id, user_id, text, created_at)"
    " VALUES (:event_id, :user_id, 'Hola', :created_at)"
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
def repo(connection: AsyncConnection) -> SqlSupervisionRepository:
    sessions = async_sessionmaker(
        bind=connection,
        class_=AsyncSession,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )
    return SqlSupervisionRepository(sessions)


async def _user(
    connection: AsyncConnection,
    *,
    created_days_ago: float,
    login_days_ago: float,
    status: str = "active",
    deleted: bool = False,
) -> uuid.UUID:
    result = await connection.execute(
        INSERT_USER,
        {
            "email": f"{PREFIX}-{uuid.uuid4().hex}@example.test",
            "status": status,
            "created_at": NOW - timedelta(days=created_days_ago),
            "last_login_at": NOW - timedelta(days=login_days_ago),
            "deleted_at": NOW if deleted else None,
        },
    )
    created: uuid.UUID = result.scalar_one()
    return created


async def _event(
    connection: AsyncConnection, starts_at: datetime, category: str = "lunar"
) -> uuid.UUID:
    result = await connection.execute(
        INSERT_EVENT,
        {
            "external_id": f"{PREFIX}-{uuid.uuid4().hex}",
            "title": f"Esdeveniment {starts_at:%d/%m %H:%M}",
            "category": category,
            "starts_at": starts_at,
        },
    )
    created: uuid.UUID = result.scalar_one()
    return created


def _delta(after: UsageMetrics, before: UsageMetrics) -> dict[str, object]:
    def windows(name: str) -> tuple[int, int]:
        a, b = getattr(after, name), getattr(before, name)
        return (a.last_7_days - b.last_7_days, a.last_30_days - b.last_30_days)

    return {
        "total_users": after.total_users - before.total_users,
        "active_today": after.active_today - before.active_today,
        "active_last_7_days": after.active_last_7_days - before.active_last_7_days,
        "new_users": windows("new_users"),
        "subscriptions": windows("subscriptions"),
        "posts": windows("posts"),
        "outings": windows("outings"),
        "chat_messages": windows("chat_messages"),
    }


# 2026-12-01 12:00 UTC: «last 7 days» starts on 25 November at 00:00 UTC.
WEEK_START = datetime(2026, 11, 25, tzinfo=UTC)


async def _add(
    connection: AsyncConnection, statement: TextClause, **params: object
) -> None:
    await connection.execute(statement, params)


async def test_c3_c4_usage_metrics_count_only_active_accounts_and_recent_activity(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    before = await repo.usage_metrics(NOW)

    # Active today by signing in, and new this week.
    today = await _user(connection, created_days_ago=2, login_days_ago=1 / 24)
    # Active today by keeping the streak (signed in long ago), new this month.
    streak = await _user(connection, created_days_ago=20, login_days_ago=10)
    await connection.execute(INSERT_STREAK, {"user_id": streak, "day": NOW.date()})
    # Active this week, not today.
    await _user(connection, created_days_ago=40, login_days_ago=3)
    # Not active lately.
    await _user(connection, created_days_ago=60, login_days_ago=20)
    # Suspended and deleted accounts are not users, however active.
    suspended = await _user(
        connection, created_days_ago=1, login_days_ago=0, status="suspended"
    )
    await _user(connection, created_days_ago=1, login_days_ago=0, deleted=True)

    event = await _event(connection, NOW + timedelta(days=3))
    for user, days_ago in ((today, 1), (streak, 15)):
        await _add(
            connection,
            INSERT_SUBSCRIPTION,
            user_id=user,
            event_id=event,
            created_at=NOW - timedelta(days=days_ago),
        )
    # Posts: this week, long ago, by a suspended account (activity counts it),
    # exactly at the start of the week and one second before it.
    for author, created_at in (
        (today, NOW - timedelta(days=2)),
        (today, NOW - timedelta(days=40)),
        (suspended, NOW - timedelta(days=1)),
        (today, WEEK_START),
        (today, WEEK_START - timedelta(seconds=1)),
    ):
        await _add(
            connection,
            INSERT_POST,
            event_id=event,
            user_id=author,
            created_at=created_at,
        )
    # Outings with and without an event.
    await _add(
        connection,
        INSERT_OUTING,
        author_id=today,
        event_id=event,
        created_at=NOW - timedelta(days=1),
    )
    await _add(
        connection,
        INSERT_OUTING,
        author_id=streak,
        event_id=None,
        created_at=NOW - timedelta(days=10),
    )
    # Chat: one message in the room of the event and one direct message.
    room = (await connection.execute(INSERT_ROOM, {"event_id": event})).scalar_one()
    await _add(
        connection,
        INSERT_ROOM_MESSAGE,
        room_id=room,
        author_id=today,
        sent_at=NOW - timedelta(days=2),
        client_message_id=uuid.uuid4(),
    )
    first, second = sorted((today, streak))
    conversation = (
        await connection.execute(
            INSERT_CONVERSATION, {"user_a_id": first, "user_b_id": second}
        )
    ).scalar_one()
    await _add(
        connection,
        INSERT_DIRECT_MESSAGE,
        conversation_id=conversation,
        sender_id=today,
        sent_at=NOW - timedelta(days=20),
        client_message_id=uuid.uuid4(),
    )

    after = await repo.usage_metrics(NOW)

    assert after.generated_at == NOW
    assert _delta(after, before) == {
        "total_users": 4,
        "active_today": 2,
        "active_last_7_days": 3,
        "new_users": (1, 2),
        "subscriptions": (1, 2),
        "posts": (3, 4),
        "outings": (1, 2),
        "chat_messages": (1, 2),
    }


async def _march_events(connection: AsyncConnection) -> dict[str, uuid.UUID]:
    events = {
        "first": await _event(connection, MARCH_2031),
        "solar": await _event(connection, MARCH_2031 + timedelta(days=4), "solar"),
        "late": await _event(connection, MARCH_2031 + timedelta(days=4, hours=2)),
        "april": await _event(connection, MARCH_2031 + timedelta(days=40)),
    }
    user = await _user(connection, created_days_ago=1, login_days_ago=0)
    await connection.execute(
        INSERT_SUBSCRIPTION,
        {"user_id": user, "event_id": events["first"], "created_at": NOW},
    )
    for _ in range(2):
        await connection.execute(
            INSERT_POST,
            {"event_id": events["first"], "user_id": user, "created_at": NOW},
        )
    await _add(
        connection,
        INSERT_OUTING,
        author_id=user,
        event_id=events["first"],
        created_at=NOW,
    )
    return events


MARCH = EventFilter(starts_from=date(2031, 3, 1), starts_to=date(2031, 3, 31))


async def test_c2_events_go_from_the_latest_start_with_their_counts(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    events = await _march_events(connection)

    page = await repo.list_events(MARCH, None, 10)

    assert [e.id for e in page] == [events["late"], events["solar"], events["first"]]
    first = page[-1]
    assert (first.subscriptions, first.posts, first.outings) == (1, 2, 1)
    assert (page[0].subscriptions, page[0].posts) == (0, 0)
    assert first.source == "catalog"
    assert first.starts_at == MARCH_2031


async def test_c2_the_category_filter_keeps_only_that_category(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    events = await _march_events(connection)

    page = await repo.list_events(
        EventFilter(
            category="solar", starts_from=MARCH.starts_from, starts_to=MARCH.starts_to
        ),
        None,
        10,
    )

    assert [e.id for e in page] == [events["solar"]]


async def test_c2_the_last_day_of_the_range_counts_whole(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    events = await _march_events(connection)

    page = await repo.list_events(
        EventFilter(starts_from=date(2031, 3, 5), starts_to=date(2031, 3, 5)), None, 10
    )

    assert [e.id for e in page] == [events["late"], events["solar"]]


async def test_c2_the_position_continues_after_the_last_event_seen(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    events = await _march_events(connection)
    [latest] = await repo.list_events(MARCH, None, 1)

    rest = await repo.list_events(
        MARCH, EventPosition(starts_at=latest.starts_at, id=latest.id), 10
    )

    assert [e.id for e in rest] == [events["solar"], events["first"]]


async def test_c2_the_filter_and_the_position_work_together(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    events = await _march_events(connection)
    lunar_march = EventFilter(
        category="lunar", starts_from=MARCH.starts_from, starts_to=MARCH.starts_to
    )
    [latest] = await repo.list_events(lunar_march, None, 1)

    rest = await repo.list_events(
        lunar_march, EventPosition(starts_at=latest.starts_at, id=latest.id), 10
    )

    assert latest.id == events["late"]
    assert [e.id for e in rest] == [events["first"]]


async def test_c2_events_that_start_at_the_same_time_are_ordered_by_id(
    repo: SqlSupervisionRepository, connection: AsyncConnection
) -> None:
    same_time = MARCH_2031 + timedelta(days=10)
    ids = sorted(
        [await _event(connection, same_time), await _event(connection, same_time)],
        reverse=True,
    )
    day = EventFilter(starts_from=date(2031, 3, 11), starts_to=date(2031, 3, 11))

    [first] = await repo.list_events(day, None, 1)
    rest = await repo.list_events(
        day, EventPosition(starts_at=first.starts_at, id=first.id), 10
    )

    assert [first.id, *(e.id for e in rest)] == ids
