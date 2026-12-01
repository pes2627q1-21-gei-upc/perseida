import uuid
from collections.abc import Sequence

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.devices.models import DeviceRegistration, Platform
from app.infrastructure.devices.tables import DeviceRegistrationRow
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.users.tables import UserIdentityRow


class SqlDeviceRegistry:
    """``DeviceRegistry`` over PostgreSQL (TG-73)."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def register(
        self, user_id: uuid.UUID, token: str, platform: Platform
    ) -> DeviceRegistration:
        new = DeviceRegistration.create(user_id, token, platform)
        insert_statement = insert(DeviceRegistrationRow).values(
            id=new.id,
            user_id=new.user_id,
            token=new.token,
            platform=new.platform.value,
            created_at=new.created_at,
            updated_at=new.updated_at,
        )
        # Atomic upsert: a known token moves to this user and keeps its id and
        # created_at. updated_at takes the statement's own timestamp (now() would
        # be the transaction start) and never goes backwards.
        statement = insert_statement.on_conflict_do_update(
            index_elements=["token"],
            set_={
                "user_id": insert_statement.excluded.user_id,
                "platform": insert_statement.excluded.platform,
                "updated_at": func.greatest(
                    insert_statement.excluded.updated_at,
                    DeviceRegistrationRow.__table__.c.updated_at,
                ),
            },
        ).returning(DeviceRegistrationRow)
        with database_errors():
            async with self._session_factory() as session:
                row = (await session.scalars(statement)).one()
                await session.commit()
        return DeviceRegistration.model_validate(row, from_attributes=True)

    async def unregister(self, user_id: uuid.UUID, token: str) -> None:
        statement = delete(DeviceRegistrationRow).where(
            col(DeviceRegistrationRow.token) == token,
            col(DeviceRegistrationRow.user_id) == user_id,
        )
        with database_errors():
            async with self._session_factory() as session:
                await session.execute(statement)
                await session.commit()

    async def unregister_by_google_sub(self, google_sub: str, token: str) -> None:
        # The account status is deliberately not filtered: a suspended or deleted
        # account can still drop its device on logout.
        owner = select(col(UserIdentityRow.user_id)).where(
            col(UserIdentityRow.provider) == "google",
            col(UserIdentityRow.subject) == google_sub,
        )
        statement = delete(DeviceRegistrationRow).where(
            col(DeviceRegistrationRow.token) == token,
            col(DeviceRegistrationRow.user_id).in_(owner),
        )
        with database_errors():
            async with self._session_factory() as session:
                await session.execute(statement)
                await session.commit()

    async def tokens_of(self, user_id: uuid.UUID) -> list[str]:
        statement = select(col(DeviceRegistrationRow.token)).where(
            col(DeviceRegistrationRow.user_id) == user_id
        )
        with database_errors():
            async with self._session_factory() as session:
                return list((await session.scalars(statement)).all())

    async def purge(self, tokens: Sequence[str]) -> None:
        if not tokens:
            return
        statement = delete(DeviceRegistrationRow).where(
            col(DeviceRegistrationRow.token).in_(tokens)
        )
        with database_errors():
            async with self._session_factory() as session:
                await session.execute(statement)
                await session.commit()
