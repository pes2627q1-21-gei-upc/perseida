from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager

from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError


@contextmanager
def database_errors() -> Iterator[None]:
    """Map a connection failure to ``ExternalServiceError`` (no details leak)."""
    try:
        yield
    except (OperationalError, InterfaceError, OSError) as exc:
        raise ExternalServiceError(DATABASE_UNAVAILABLE) from exc


@asynccontextmanager
async def database_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    """A session of ``session_factory`` whose connection failures, opening it or
    inside the block, reach the caller as ``ExternalServiceError``."""
    with database_errors():
        async with session_factory() as session:
            yield session
