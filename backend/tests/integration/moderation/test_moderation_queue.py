"""SqlModerationQueue, the persistent moderation queue (TG-81, task 2/8).

Criterion ``cua`` of the US: arrival order, idempotent enqueue, claim without side
effects, complete, fail with backoff, survival to a restart and no loss. Real
PostgreSQL; the tests delete only the rows of their own content ids.
"""

import os
import uuid
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.domain.moderation.models import ContentKind, QueueItem
from app.domain.moderation.ports import ModerationQueue
from app.infrastructure.moderation.queue_repository import SqlModerationQueue
from app.infrastructure.persistence.config import DatabaseSettings
from tests.integration.test_post_repository import (  # noqa: F401
    _migrated,
    _preexisting_data_is_kept,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

POST = ContentKind.POST
CHAT = ContentKind.CHAT_MESSAGE
DIRECT = ContentKind.DIRECT_MESSAGE
ROWS = text(
    "SELECT content_type, content_id, version, attempts FROM moderation_queue"
    " WHERE content_id = ANY(:ids) ORDER BY id"
)
COLUMNS = text(
    "SELECT column_name FROM information_schema.columns"
    " WHERE table_name = 'moderation_queue'"
)
FOREIGN_KEYS = text(
    "SELECT count(*) FROM information_schema.table_constraints"
    " WHERE table_name = 'moderation_queue' AND constraint_type = 'FOREIGN KEY'"
)
DELETE_OWN = text("DELETE FROM moderation_queue WHERE content_id = ANY(:ids)")


def _now() -> datetime:
    return datetime.now(UTC)


class Env:
    """Session factory plus the content ids created by one test."""

    def __init__(self, factory: async_sessionmaker[AsyncSession]) -> None:
        self.factory = factory
        self.ids: list[uuid.UUID] = []

    def new_id(self) -> uuid.UUID:
        content_id = uuid.uuid4()
        self.ids.append(content_id)
        return content_id

    def queue(self) -> SqlModerationQueue:
        return SqlModerationQueue(self.factory)

    async def rows(self) -> list[tuple[str, uuid.UUID, int, int]]:
        async with self.factory() as session:
            result = await session.execute(ROWS, {"ids": self.ids})
        return [(r[0], r[1], r[2], r[3]) for r in result]


@pytest.fixture
async def env(_migrated: None) -> AsyncIterator[Env]:  # noqa: F811
    engine = create_async_engine(DatabaseSettings().database_url)
    environment = Env(async_sessionmaker(engine, expire_on_commit=False))
    try:
        yield environment
    finally:
        async with environment.factory() as session:
            await session.execute(DELETE_OWN, {"ids": environment.ids})
            await session.commit()
        await engine.dispose()


@pytest.fixture
def queue(env: Env) -> ModerationQueue:
    return env.queue()


async def _claim(queue: ModerationQueue) -> QueueItem:
    item = await queue.claim_next()
    assert item is not None
    return item


async def test_tg81_cua_an_empty_queue_claims_nothing(queue: ModerationQueue) -> None:
    # Own rows only: other tests may not leave rows, so an empty table is expected.
    assert await queue.claim_next() is None


async def test_tg81_cua_items_come_out_in_arrival_order_not_by_content_id(
    env: Env, queue: ModerationQueue
) -> None:
    ids = sorted((env.new_id() for _ in range(3)), key=str, reverse=True)

    for content_id in ids:
        await queue.enqueue(POST, content_id, 1)

    claimed = []
    for _ in ids:
        item = await _claim(queue)
        claimed.append(item.content_id)
        await queue.complete(item.id)
    assert claimed == ids


async def test_tg81_cua_claimed_item_carries_the_enqueued_values(
    env: Env, queue: ModerationQueue
) -> None:
    content_id = env.new_id()
    before = _now()

    await queue.enqueue(DIRECT, content_id, 4)

    item = await _claim(queue)
    assert (item.kind, item.content_id, item.version, item.attempts) == (
        DIRECT,
        content_id,
        4,
        0,
    )
    assert item.next_attempt_at <= _now() + timedelta(seconds=5)
    assert item.next_attempt_at >= before - timedelta(seconds=5)


async def test_tg81_cua_enqueueing_the_same_version_twice_keeps_one_row(
    env: Env, queue: ModerationQueue
) -> None:
    content_id = env.new_id()

    await queue.enqueue(POST, content_id, 1)
    await queue.enqueue(POST, content_id, 1)

    assert await env.rows() == [("post", content_id, 1, 0)]


async def test_tg81_cua_another_version_or_kind_with_the_same_id_is_a_new_row(
    env: Env, queue: ModerationQueue
) -> None:
    content_id = env.new_id()

    await queue.enqueue(POST, content_id, 1)
    await queue.enqueue(POST, content_id, 2)
    await queue.enqueue(CHAT, content_id, 1)

    assert await env.rows() == [
        ("post", content_id, 1, 0),
        ("post", content_id, 2, 0),
        ("chat_message", content_id, 1, 0),
    ]


async def test_tg81_cua_claiming_changes_nothing(
    env: Env, queue: ModerationQueue
) -> None:
    content_id = env.new_id()
    await queue.enqueue(POST, content_id, 1)

    first = await _claim(queue)
    second = await _claim(queue)

    assert first == second
    assert await env.rows() == [("post", content_id, 1, 0)]


async def test_tg81_cua_complete_removes_the_item_and_the_next_comes_out(
    env: Env, queue: ModerationQueue
) -> None:
    first_id, second_id = env.new_id(), env.new_id()
    await queue.enqueue(POST, first_id, 1)
    await queue.enqueue(POST, second_id, 1)

    first = await _claim(queue)
    await queue.complete(first.id)

    assert (await _claim(queue)).content_id == second_id
    assert await env.rows() == [("post", second_id, 1, 0)]


async def test_tg81_cua_complete_is_idempotent(
    env: Env, queue: ModerationQueue
) -> None:
    await queue.enqueue(POST, env.new_id(), 1)
    item = await _claim(queue)

    await queue.complete(item.id)
    await queue.complete(item.id)

    assert await env.rows() == []


async def test_tg81_cua_complete_of_an_unknown_item_is_ignored(
    queue: ModerationQueue,
) -> None:
    await queue.complete(2**62)


async def test_tg81_cua_a_completed_version_can_be_enqueued_again(
    env: Env, queue: ModerationQueue
) -> None:
    content_id = env.new_id()
    await queue.enqueue(POST, content_id, 1)
    await queue.complete((await _claim(queue)).id)

    await queue.enqueue(POST, content_id, 1)

    assert await env.rows() == [("post", content_id, 1, 0)]


async def test_tg81_cua_fail_counts_an_attempt_and_postpones_the_item(
    env: Env, queue: ModerationQueue
) -> None:
    first_id, second_id = env.new_id(), env.new_id()
    await queue.enqueue(POST, first_id, 1)
    await queue.enqueue(POST, second_id, 1)
    first = await _claim(queue)

    await queue.fail(first.id, _now() + timedelta(hours=1))

    # The postponed item is skipped and the next one comes out.
    assert (await _claim(queue)).content_id == second_id
    assert await env.rows() == [("post", first_id, 1, 1), ("post", second_id, 1, 0)]


async def test_tg81_cua_a_postponed_item_is_the_only_one_and_does_not_come_out(
    env: Env, queue: ModerationQueue
) -> None:
    await queue.enqueue(POST, env.new_id(), 1)
    item = await _claim(queue)

    await queue.fail(item.id, _now() + timedelta(hours=1))

    assert await queue.claim_next() is None


async def test_tg81_cua_an_item_whose_time_has_passed_comes_out_again_with_attempts(
    env: Env, queue: ModerationQueue
) -> None:
    content_id = env.new_id()
    await queue.enqueue(POST, content_id, 1)
    item = await _claim(queue)
    due = _now() - timedelta(minutes=1)

    await queue.fail(item.id, due)
    await queue.fail(item.id, due)

    again = await _claim(queue)
    assert again.id == item.id
    assert again.attempts == 2
    assert again.next_attempt_at == due


async def test_tg81_cua_fail_of_an_unknown_item_is_ignored(
    queue: ModerationQueue,
) -> None:
    await queue.fail(2**62, _now())


async def test_tg81_cua_the_queue_survives_a_new_session_factory(env: Env) -> None:
    content_id = env.new_id()
    await env.queue().enqueue(POST, content_id, 2)
    item = await _claim(env.queue())
    await env.queue().fail(item.id, _now() - timedelta(seconds=1))

    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        restarted = SqlModerationQueue(async_sessionmaker(engine))
        again = await _claim(restarted)
    finally:
        await engine.dispose()

    assert (again.content_id, again.version, again.attempts) == (content_id, 2, 1)


async def test_tg81_cua_the_row_has_no_text_and_no_foreign_key(env: Env) -> None:
    async with env.factory() as session:
        columns = {row[0] for row in await session.execute(COLUMNS)}
        foreign_keys = await session.scalar(FOREIGN_KEYS)

    assert columns == {
        "id",
        "content_type",
        "content_id",
        "version",
        "attempts",
        "next_attempt_at",
        "created_at",
    }
    assert foreign_keys == 0


@pytest.mark.parametrize("count", [25])
async def test_tg81_cua_no_item_is_lost(
    count: int, env: Env, queue: ModerationQueue
) -> None:
    new_id: Callable[[], uuid.UUID] = env.new_id
    expected = [new_id() for _ in range(count)]
    for content_id in expected:
        await queue.enqueue(POST, content_id, 1)

    processed = []
    for _ in range(count):
        item = await _claim(queue)
        processed.append(item.content_id)
        await queue.complete(item.id)

    assert processed == expected
    assert await queue.claim_next() is None
    assert await env.rows() == []
