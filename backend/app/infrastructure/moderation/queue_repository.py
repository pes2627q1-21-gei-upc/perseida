import uuid

from pydantic import AwareDatetime
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import Insert, insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind, QueueItem
from app.infrastructure.moderation.queue_table import ModerationQueueRow


def enqueue_statement(kind: ContentKind, content_id: uuid.UUID, version: int) -> Insert:
    """Idempotent insert of a content version into the queue. The content
    repositories run it in the transaction that saves the content (TG-81)."""
    return (
        insert(ModerationQueueRow)
        .values(content_type=kind.value, content_id=content_id, version=version)
        .on_conflict_do_nothing(
            index_elements=["content_type", "content_id", "version"]
        )
    )


class SqlModerationQueue:
    """Persistent moderation queue in PostgreSQL (TG-81). Made for a single worker:
    ``claim_next`` locks nothing. Each call uses its own session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def enqueue(
        self, kind: ContentKind, content_id: uuid.UUID, version: int
    ) -> None:
        async with self._session_factory() as session, session.begin():
            await session.execute(enqueue_statement(kind, content_id, version))

    async def claim_next(self) -> QueueItem | None:
        statement = (
            select(ModerationQueueRow)
            .where(col(ModerationQueueRow.next_attempt_at) <= func.now())
            .order_by(col(ModerationQueueRow.id))
            .limit(1)
        )
        async with self._session_factory() as session:
            row = (await session.execute(statement)).scalar_one_or_none()
        if row is None or row.id is None:
            return None
        return QueueItem(
            id=row.id,
            kind=ContentKind(row.content_type),
            content_id=row.content_id,
            version=row.version,
            attempts=row.attempts,
            next_attempt_at=row.next_attempt_at,
        )

    async def complete(self, item_id: int) -> None:
        statement = delete(ModerationQueueRow).where(
            col(ModerationQueueRow.id) == item_id
        )
        async with self._session_factory() as session, session.begin():
            await session.execute(statement)

    async def fail(self, item_id: int, next_attempt_at: AwareDatetime) -> None:
        statement = (
            update(ModerationQueueRow)
            .where(col(ModerationQueueRow.id) == item_id)
            .values(
                attempts=col(ModerationQueueRow.attempts) + 1,
                next_attempt_at=next_attempt_at,
            )
        )
        async with self._session_factory() as session, session.begin():
            await session.execute(statement)
