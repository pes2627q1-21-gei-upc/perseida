import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def lock_pair(session: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> None:
    """Serialize, across all application instances, what touches a pair of users.

    Blocking, sending direct messages and following take the same transaction
    lock, so none of them interleaves with another for the same pair.
    """
    key = ":".join(str(value) for value in sorted((a, b)))
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:pair, 0))"),
        {"pair": key},
    )
