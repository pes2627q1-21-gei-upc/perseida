"""SqlActivityTotals against PostgreSQL (TG-862): the totals the achievements read."""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.achievements.models import AchievementKind
from app.domain.events.models import (
    EventCategory,
    EventDraft,
    EventSourceName,
    EventSubscription,
)
from app.domain.users.models import User
from app.infrastructure.achievements.activity_totals import (
    SqlActivityJournal,
    SqlActivityTotals,
)
from app.infrastructure.direct_chat.repository import SqlDirectConversationRepository
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.events.subscription_repository import (
    SqlEventSubscriptionRepository,
)
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime.now(UTC)
# The users and events of these tests; what hangs from them goes too (CASCADE),
# except the direct conversations and messages, which RESTRICT the users.
INSERT_MESSAGE = text(
    "INSERT INTO direct_messages"
    " (conversation_id, sender_id, text, client_message_id, moderation_status)"
    " VALUES (:conversation, :sender, :text, :client, 'approved')"
)
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM direct_messages WHERE conversation_id IN"
        " (SELECT c.id FROM direct_conversations c JOIN users u"
        " ON u.id IN (c.user_a_id, c.user_b_id)"
        " WHERE u.email LIKE 'totals-%@test.cat')"
    ),
    text(
        "DELETE FROM direct_conversations c USING users u"
        " WHERE u.id IN (c.user_a_id, c.user_b_id)"
        " AND u.email LIKE 'totals-%@test.cat'"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE 'totals-%@test.cat')"
    ),
    text("DELETE FROM users WHERE email LIKE 'totals-%@test.cat'"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE 'test-totals-%'"),
)


@pytest.fixture(scope="module")
def _migrated() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_migrated: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def factory(_migrated: None) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(DatabaseSettings().database_url)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        yield session_factory
    finally:
        async with session_factory() as session:
            for statement in DELETE_OWN_ROWS:
                await session.execute(statement)
            await session.commit()
        await engine.dispose()


async def _user(factory: async_sessionmaker[AsyncSession]) -> User:
    user = User.create(
        google_sub=f"sub-{uuid.uuid4()}", email=f"totals-{uuid.uuid4()}@test.cat"
    )
    return await SqlUserRepository(factory).add(user)


async def _subscribe(factory: async_sessionmaker[AsyncSession], user: User) -> None:
    external_id = f"test-totals-{uuid.uuid4()}"
    events = SqlEventRepository(factory)
    await events.upsert_many(
        [
            EventDraft(
                source=EventSourceName.CATALOG,
                external_id=external_id,
                title="Gemínides",
                summary="Pluja d'estels",
                category=EventCategory.METEOR_SHOWER,
                starts_at=NOW + timedelta(days=1),
                ends_at=NOW + timedelta(days=1, hours=4),
            )
        ]
    )
    async with factory() as session:
        event_id = (
            await session.execute(
                text("SELECT id FROM astronomical_events WHERE external_id = :e"),
                {"e": external_id},
            )
        ).scalar_one()
    event = await events.get(uuid.UUID(str(event_id)))
    assert event is not None
    subscription = EventSubscription.create(user.id, event, NOW)
    await SqlEventSubscriptionRepository(factory).add(subscription)


async def test_tg862_a_new_user_has_no_activity(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    user = await _user(factory)

    totals = await SqlActivityTotals(factory).of(user.id)

    assert totals[AchievementKind.QUIZ_COMPLETED] == 0
    assert totals[AchievementKind.QUIZ_PERFECT] == 0
    assert totals[AchievementKind.EVENT_SUBSCRIPTION] == 0
    assert totals[AchievementKind.MESSAGE_SENT] == 0
    assert totals[AchievementKind.MINIGAME_PLAYED] == 0
    assert totals[AchievementKind.EVENT_EXPORTED] == 0
    assert totals[AchievementKind.ACHIEVEMENT_SHARED] == 0


async def test_tg862_subscriptions_and_messages_sent_are_counted(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    me, other = await _user(factory), await _user(factory)
    await _subscribe(factory, me)
    await _subscribe(factory, me)
    conversation, _ = await SqlDirectConversationRepository(factory).get_or_create(
        me.id, other.id
    )
    # Straight into the table: the repository would also queue them in the
    # outbox, and the outbox tests running alongside would deliver them.
    async with factory() as session:
        for text_ in ("hola", "com va?"):
            await session.execute(
                INSERT_MESSAGE,
                {
                    "conversation": conversation.id,
                    "sender": me.id,
                    "text": text_,
                    "client": uuid.uuid4(),
                },
            )
        await session.commit()

    mine = await SqlActivityTotals(factory).of(me.id)
    theirs = await SqlActivityTotals(factory).of(other.id)

    assert mine[AchievementKind.EVENT_SUBSCRIPTION] == 2
    assert mine[AchievementKind.MESSAGE_SENT] == 2
    assert theirs[AchievementKind.MESSAGE_SENT] == 0


async def test_tg862_an_unreachable_database_is_reported_as_unavailable() -> None:
    dead = create_async_engine("postgresql+asyncpg://u:p@127.0.0.1:1/none")
    try:
        with pytest.raises(ExternalServiceError) as error:
            await SqlActivityTotals(
                async_sessionmaker(dead, expire_on_commit=False)
            ).of(uuid.uuid7())
    finally:
        await dead.dispose()

    assert error.value.code == DATABASE_UNAVAILABLE


async def test_tg862_exports_and_shares_are_counted_once_per_subject(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    me = await _user(factory)
    journal = SqlActivityJournal(factory)
    event_id, fita_a, fita_b = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()

    await journal.add(me.id, AchievementKind.EVENT_EXPORTED, event_id)
    await journal.add(me.id, AchievementKind.EVENT_EXPORTED, event_id)
    await journal.add(me.id, AchievementKind.ACHIEVEMENT_SHARED, fita_a)
    await journal.add(me.id, AchievementKind.ACHIEVEMENT_SHARED, fita_b)

    totals = await SqlActivityTotals(factory).of(me.id)

    assert totals[AchievementKind.EVENT_EXPORTED] == 1
    assert totals[AchievementKind.ACHIEVEMENT_SHARED] == 2
