"""Role of the E2E identity, written straight to the users tables."""

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.application.users.errors import EMAIL_ALREADY_REGISTERED
from app.domain.shared.errors import ConflictError
from app.infrastructure.users.tables import UserIdentityRow, UserRow


class SqlTestRoleStore:
    def __init__(self, factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = factory

    async def set_role(self, subject: str, email: str, role: str) -> None:
        async with self._factory() as session, session.begin():
            user_id = select(col(UserIdentityRow.user_id)).where(
                col(UserIdentityRow.provider) == "google",
                col(UserIdentityRow.subject) == subject,
            )
            result = await session.execute(
                update(UserRow)
                .where(col(UserRow.id).in_(user_id), col(UserRow.email) == email)
                .values(role=role)
                .returning(col(UserRow.id))
            )
            if result.scalar_one_or_none() is None:
                raise ConflictError(EMAIL_ALREADY_REGISTERED)
