"""Common fixture of the chat integration tests: the moderation queue (TG-81).

Saving a chat message queues it for moderation in the same transaction (TG-81,
task 3/8). The rows of ``moderation_queue`` are generic and have no FK, so the
cascades that remove the messages of a test do not reach them: this fixture
removes, after each test, the ``chat_message`` rows queued since it started.

The migration tests of this folder move the schema; while the table does not
exist there is nothing to remember nor to remove.
"""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

QUEUE_EXISTS = text("SELECT to_regclass('moderation_queue') IS NOT NULL")
LAST_QUEUED = text("SELECT max(id) FROM moderation_queue")
DELETE_QUEUED_SINCE = text(
    "DELETE FROM moderation_queue WHERE content_type = 'chat_message' AND id > :last"
)


async def _last_queued(connection: AsyncConnection) -> int | None:
    if not await connection.scalar(QUEUE_EXISTS):
        return None
    return int(await connection.scalar(LAST_QUEUED) or 0)


@pytest.fixture(autouse=True)
async def _queued_chat_messages_are_removed() -> AsyncIterator[None]:
    from app.infrastructure.persistence.config import DatabaseSettings

    engine = create_async_engine(DatabaseSettings().database_url, poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            last = await _last_queued(connection)
        yield
        async with engine.begin() as connection:
            if await connection.scalar(QUEUE_EXISTS):
                await connection.execute(DELETE_QUEUED_SINCE, {"last": last or 0})
    finally:
        await engine.dispose()
