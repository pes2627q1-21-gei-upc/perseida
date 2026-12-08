import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Select, delete, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.outings.models import (
    Outing,
    OutingAuthor,
    OutingCursor,
    OutingDetails,
    OutingPlace,
    OutingRepositoryPage,
)
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.last_write_wins import STALE_WRITE
from app.domain.shared.location import Location
from app.infrastructure.outings.tables import OutingParticipantRow, OutingRow
from app.infrastructure.users.tables import UserRow


def _to_place(row: OutingRow) -> OutingPlace | None:
    if row.place_name is None:
        return None
    return OutingPlace(name=row.place_name, address=row.place_address or "")


def _to_details(row: OutingRow, author: UserRow) -> OutingDetails:
    return OutingDetails(
        outing=Outing(
            id=row.id,
            author_id=row.author_id,
            title=row.title,
            description=row.description,
            starts_at=row.starts_at,
            ends_at=row.ends_at,
            location=Location(latitude=row.latitude, longitude=row.longitude),
            place=_to_place(row),
            event_id=row.event_id,
            created_at=row.created_at,
            updated_at=row.updated_at,
            client_id=row.client_id,
        ),
        author=OutingAuthor(
            id=author.id,
            display_name=author.display_name,
            avatar_url=author.avatar_url,
        ),
    )


def _to_values(outing: Outing) -> dict[str, Any]:
    return {
        "author_id": outing.author_id,
        "event_id": outing.event_id,
        "title": outing.title,
        "description": outing.description,
        "starts_at": outing.starts_at,
        "ends_at": outing.ends_at,
        "latitude": outing.location.latitude,
        "longitude": outing.location.longitude,
        "place_name": outing.place.name if outing.place else None,
        "place_address": outing.place.address if outing.place else None,
        "created_at": outing.created_at,
        "updated_at": outing.updated_at,
    }


def _with_author() -> Select[OutingRow, UserRow]:
    # A hidden outing (TG-740) is not found by anyone, its author included.
    return (
        select(OutingRow, UserRow)
        .join(UserRow, col(UserRow.id) == col(OutingRow.author_id))
        .where(col(OutingRow.hidden_at).is_(None))
    )


def _by_client_id(
    author_id: uuid.UUID, client_id: uuid.UUID
) -> Select[OutingRow, UserRow]:
    # Served by the unique (author_id, client_id).
    return _with_author().where(
        col(OutingRow.author_id) == author_id, col(OutingRow.client_id) == client_id
    )


async def _not_written(session: AsyncSession, outing_id: uuid.UUID) -> Exception:
    """The error of a conditional write that touched no row: the outing is newer
    (with its stored state and author) or it does not exist."""
    found = (
        await session.execute(_with_author().where(col(OutingRow.id) == outing_id))
    ).one_or_none()
    if found is None:
        return NotFoundError(OUTING_NOT_FOUND, "Outing not found")
    return StaleWriteError(
        STALE_WRITE,
        "The outing was changed after this write",
        current=_to_details(*found),
    )


class SqlOutingRepository:
    """``OutingRepository`` on PostgreSQL; each call is its own transaction."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def get(self, outing_id: uuid.UUID) -> OutingDetails | None:
        async with self._session_factory() as session:
            result = await session.execute(
                _with_author().where(col(OutingRow.id) == outing_id)
            )
            found = result.one_or_none()
            return None if found is None else _to_details(*found)

    async def add(self, outing: Outing) -> None:
        async with self._session_factory() as session, session.begin():
            session.add(
                OutingRow(
                    id=outing.id, client_id=outing.client_id, **_to_values(outing)
                )
            )

    async def add_with_author_participant(self, outing: Outing) -> Outing:
        # The conflict target is explicit: only a repeated (author, client_id) is
        # swallowed (a NULL client_id never conflicts); a repeated id still fails.
        insert_outing = (
            insert(OutingRow)
            .values(id=outing.id, client_id=outing.client_id, **_to_values(outing))
            .on_conflict_do_nothing(index_elements=["author_id", "client_id"])
            .returning(col(OutingRow.id))
        )
        async with self._session_factory() as session, session.begin():
            inserted = await session.scalar(insert_outing)
            if inserted is None and outing.client_id is not None:
                # Conflict: a resend or a concurrent create stored it first, with
                # its participant; nothing more is stored.
                stored = (
                    await session.execute(
                        _by_client_id(outing.author_id, outing.client_id)
                    )
                ).one()
                return _to_details(*stored).outing
            session.add(
                OutingParticipantRow(
                    outing_id=outing.id,
                    user_id=outing.author_id,
                    joined_at=outing.created_at,
                )
            )
        return outing

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_id: uuid.UUID
    ) -> OutingDetails | None:
        async with self._session_factory() as session:
            found = (
                await session.execute(_by_client_id(author_id, client_id))
            ).one_or_none()
        return None if found is None else _to_details(*found)

    async def save(self, outing: Outing) -> None:
        # Last-write-wins inside the UPDATE (TG-66): a concurrent write waits for
        # the row lock and then checks the condition against the new row.
        statement = (
            update(OutingRow)
            .where(
                col(OutingRow.id) == outing.id,
                col(OutingRow.updated_at) <= outing.updated_at,
            )
            .values(**_to_values(outing))
            .returning(col(OutingRow.id))
        )
        async with self._session_factory() as session, session.begin():
            if await session.scalar(statement) is None:
                raise await _not_written(session, outing.id)

    async def delete(self, outing_id: uuid.UUID, *, at: datetime | None = None) -> None:
        statement = delete(OutingRow).where(col(OutingRow.id) == outing_id)
        if at is None:
            async with self._session_factory() as session, session.begin():
                await session.execute(statement)
            return
        # Last-write-wins inside the DELETE (TG-66).
        conditional = statement.where(col(OutingRow.updated_at) <= at).returning(
            col(OutingRow.id)
        )
        async with self._session_factory() as session, session.begin():
            if await session.scalar(conditional) is None:
                raise await _not_written(session, outing_id)

    async def list_upcoming(
        self,
        now: datetime,
        *,
        after: OutingCursor | None = None,
        limit: int,
        event_id: uuid.UUID | None = None,
        author_id: uuid.UUID | None = None,
    ) -> OutingRepositoryPage:
        query = _with_author().where(col(OutingRow.starts_at) >= now)
        if after is not None:
            # Row comparison: PostgreSQL can use the (starts_at, id) order, so deep
            # pages do not read the rows before the cursor.
            query = query.where(
                tuple_(col(OutingRow.starts_at), col(OutingRow.id))
                > tuple_(after.starts_at, after.id)
            )
        if event_id is not None:
            query = query.where(col(OutingRow.event_id) == event_id)
        if author_id is not None:
            query = query.where(col(OutingRow.author_id) == author_id)
        # One more row than asked tells whether there is a next page.
        query = query.order_by(col(OutingRow.starts_at), col(OutingRow.id)).limit(
            limit + 1
        )
        async with self._session_factory() as session:
            rows = (await session.execute(query)).all()
        outings = [_to_details(row, author) for row, author in rows[:limit]]
        next_cursor = None
        if len(rows) > limit:
            last = outings[-1].outing
            next_cursor = OutingCursor(starts_at=last.starts_at, id=last.id)
        return OutingRepositoryPage(outings=outings, next_cursor=next_cursor)
