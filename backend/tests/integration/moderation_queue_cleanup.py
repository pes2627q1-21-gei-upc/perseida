"""Removal of the rows a test queued for moderation (TG-81, task 3/8).

Saving a content queues it for moderation in the same transaction. The rows of
``moderation_queue`` are generic and have no FK, so the cascades that remove the
content of a test do not reach them: ``queued_rows_removed`` remembers the last
queued id and, on exit, removes the rows of ``content_type`` queued since then.

The migration tests move the schema; while the table does not exist there is
nothing to remember nor to remove.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

QUEUE_EXISTS = text("SELECT to_regclass('moderation_queue') IS NOT NULL")
LAST_QUEUED = text("SELECT max(id) FROM moderation_queue")
DELETE_QUEUED_SINCE = text(
    "DELETE FROM moderation_queue WHERE content_type = :content_type AND id > :last"
)


async def _last_queued(connection: AsyncConnection) -> int | None:
    if not await connection.scalar(QUEUE_EXISTS):
        return None
    return int(await connection.scalar(LAST_QUEUED) or 0)


@asynccontextmanager
async def queued_rows_removed(content_type: str) -> AsyncIterator[None]:
    """Remove, on exit, the rows of ``content_type`` queued inside the block."""
    from app.infrastructure.persistence.config import DatabaseSettings

    engine = create_async_engine(DatabaseSettings().database_url, poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            last = await _last_queued(connection)
        yield
        # Edge case: if the table did not exist on entry (``last is None``), every
        # row of ``content_type`` is removed, and after a downgrade/upgrade the
        # identity restarts. Acceptable: the CI gives each worker its own database.
        async with engine.begin() as connection:
            if await connection.scalar(QUEUE_EXISTS):
                await connection.execute(
                    DELETE_QUEUED_SINCE,
                    {"content_type": content_type, "last": last or 0},
                )
    finally:
        await engine.dispose()


REVIEW_EXISTS = text("SELECT to_regclass('moderation_review') IS NOT NULL")
LAST_REVIEWED = text("SELECT max(id) FROM moderation_review")
DELETE_REVIEWED_SINCE = text("DELETE FROM moderation_review WHERE id > :last")


@asynccontextmanager
async def reviewed_rows_removed() -> AsyncIterator[None]:
    """Remove, on exit, the rows of ``moderation_review`` written inside the block.

    TG-812: like the queue, the review has no FK to the content, so a test that
    sends content to review removes its rows by hand.
    """
    from app.infrastructure.persistence.config import DatabaseSettings

    engine = create_async_engine(DatabaseSettings().database_url, poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            last = (
                int(await connection.scalar(LAST_REVIEWED) or 0)
                if await connection.scalar(REVIEW_EXISTS)
                else None
            )
        yield
        # Same edge case as the queue: no table on entry removes every row.
        async with engine.begin() as connection:
            if await connection.scalar(REVIEW_EXISTS):
                await connection.execute(DELETE_REVIEWED_SINCE, {"last": last or 0})
    finally:
        await engine.dispose()
