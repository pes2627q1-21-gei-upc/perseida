import uuid

from sqlalchemy import select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased
from sqlmodel import col, or_

from app.application.users.errors import EMAIL_ALREADY_REGISTERED
from app.domain.shared.errors import ConflictError
from app.domain.users.models import AccountStatus, User
from app.domain.users.ports import UserCursor, UserListQuery, UserPage
from app.infrastructure.users.tables import UserIdentityRow, UserRow

GOOGLE = "google"


class _SubAlreadyLinked(Exception):  # noqa: N818
    """Internal: aborts the transaction of ``add`` when the identity exists."""


def _to_domain(row: UserRow, google_sub: str) -> User:
    return User(
        id=row.id,
        google_sub=google_sub,
        email=row.email,
        display_name=row.display_name,
        avatar_url=row.avatar_url,
        preferred_language=row.preferred_language,
        role=row.role,
        status=row.status,
        created_at=row.created_at,
        last_login_at=row.last_login_at,
        deleted_at=row.deleted_at,
        suspension_reason=row.suspension_reason,
        suspended_at=row.suspended_at,
        suspended_by=row.suspended_by,
    )


class SqlUserRepository:
    """``UserRepository`` on PostgreSQL; each call is its own transaction."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def get_by_google_sub(self, google_sub: str) -> User | None:
        async with self._session_factory() as session:
            return await self._find(session, google_sub)

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        async with self._session_factory() as session:
            result = await session.execute(
                select(UserRow, col(UserIdentityRow.subject))
                .join(UserIdentityRow, col(UserIdentityRow.user_id) == col(UserRow.id))
                .where(
                    col(UserRow.id) == user_id,
                    col(UserIdentityRow.provider) == GOOGLE,
                )
            )
            found = result.one_or_none()
            return None if found is None else _to_domain(found[0], found[1])

    async def add(self, user: User) -> User:
        if not await self._insert(user):
            existing = await self.get_by_google_sub(user.google_sub)
            if existing is None:
                raise ConflictError(EMAIL_ALREADY_REGISTERED)
            return existing
        return user

    async def _insert(self, user: User) -> bool:
        """Insert the account and its identity; False if it already existed."""
        try:
            async with self._session_factory() as session, session.begin():
                # ON CONFLICT DO NOTHING instead of insert + catch: a concurrent
                # insert of the same email waits for the first transaction and
                # then skips, so exactly one request creates the account.
                inserted = await session.execute(
                    insert(UserRow)
                    .values(
                        id=user.id,
                        email=user.email,
                        display_name=user.display_name,
                        avatar_url=user.avatar_url,
                        preferred_language=user.preferred_language.value,
                        role=user.role.value,
                        status=user.status.value,
                        created_at=user.created_at,
                        last_login_at=user.last_login_at,
                    )
                    .on_conflict_do_nothing(index_elements=[col(UserRow.email)])
                    .returning(col(UserRow.id))
                )
                if inserted.scalar_one_or_none() is None:
                    return False
                linked = await session.execute(
                    insert(UserIdentityRow)
                    .values(provider=GOOGLE, subject=user.google_sub, user_id=user.id)
                    .on_conflict_do_nothing()
                    .returning(col(UserIdentityRow.subject))
                )
                if linked.scalar_one_or_none() is None:
                    # The sub was registered meanwhile under another email: undo.
                    raise _SubAlreadyLinked
        except _SubAlreadyLinked:
            return False
        return True

    async def save_last_login(self, user: User) -> None:
        async with self._session_factory() as session, session.begin():
            await session.execute(
                update(UserRow)
                .where(col(UserRow.id) == user.id)
                .values(last_login_at=user.last_login_at)
            )

    async def save_preferred_language(self, user: User) -> None:
        async with self._session_factory() as session, session.begin():
            await session.execute(
                update(UserRow)
                .where(col(UserRow.id) == user.id)
                .values(preferred_language=user.preferred_language.value)
            )

    @staticmethod
    async def _find(session: AsyncSession, google_sub: str) -> User | None:
        result = await session.execute(
            select(UserRow)
            .join(UserIdentityRow, col(UserIdentityRow.user_id) == col(UserRow.id))
            .where(
                col(UserIdentityRow.provider) == GOOGLE,
                col(UserIdentityRow.subject) == google_sub,
            )
        )
        row = result.scalar_one_or_none()
        return None if row is None else _to_domain(row, google_sub)


def _escape_like(text: str) -> str:
    """Escape ``\\``, ``%`` and ``_`` so they match literally in a LIKE (ADR-0024)."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class SqlUserAdminRepository:
    """``UserAdminRepository`` on PostgreSQL; each call is its own transaction."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def list_users(self, query: UserListQuery) -> UserPage:
        suspender = aliased(UserRow)
        statement = (
            select(
                UserRow,
                col(UserIdentityRow.subject),
                col(suspender.display_name),
            )
            .join(UserIdentityRow, col(UserIdentityRow.user_id) == col(UserRow.id))
            .outerjoin(suspender, col(suspender.id) == col(UserRow.suspended_by))
            .where(
                col(UserRow.deleted_at).is_(None),
                col(UserIdentityRow.provider) == GOOGLE,
            )
            .order_by(col(UserRow.created_at).desc(), col(UserRow.id).desc())
            .limit(query.limit + 1)
        )
        if query.q:
            pattern = f"%{_escape_like(query.q)}%"
            statement = statement.where(
                or_(
                    col(UserRow.email).ilike(pattern, escape="\\"),
                    col(UserRow.display_name).ilike(pattern, escape="\\"),
                )
            )
        if query.status is not None:
            statement = statement.where(col(UserRow.status) == query.status.value)
        if query.role is not None:
            statement = statement.where(col(UserRow.role) == query.role.value)
        if query.cursor is not None:
            statement = statement.where(
                tuple_(col(UserRow.created_at), col(UserRow.id))
                < tuple_(query.cursor.created_at, query.cursor.id)
            )
        async with self._session_factory() as session:
            found = (await session.execute(statement)).all()
        page_rows = found[: query.limit]
        items = [_to_domain(row, sub) for row, sub, _ in page_rows]
        suspended_by_names = {
            row.suspended_by: name
            for row, _, name in page_rows
            if row.suspended_by is not None
        }
        next_cursor = None
        if len(found) > query.limit:
            last = items[-1]
            next_cursor = UserCursor(created_at=last.created_at, id=last.id)
        return UserPage(
            items=items,
            next_cursor=next_cursor,
            suspended_by_names=suspended_by_names,
        )

    async def save_suspension(self, user: User, expected_status: AccountStatus) -> bool:
        async with self._session_factory() as session, session.begin():
            result = await session.execute(
                update(UserRow)
                .where(
                    col(UserRow.id) == user.id,
                    col(UserRow.status) == expected_status.value,
                    col(UserRow.deleted_at).is_(None),
                )
                .values(
                    status=user.status.value,
                    suspension_reason=user.suspension_reason,
                    suspended_at=user.suspended_at,
                    suspended_by=user.suspended_by,
                )
            )
        return bool(result.rowcount == 1)  # type: ignore[attr-defined]
