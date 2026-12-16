import uuid

from sqlalchemy import Select, exists, or_, select, true, union_all
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import aliased
from sqlmodel import col, tuple_

from app.application.chat.errors import CHAT_ROOM_NOT_FOUND
from app.domain.chat.models import (
    ChatAuthor,
    ChatCursor,
    ChatMessage,
    ChatRepositoryPage,
    ChatRoom,
    ChatRoomSummary,
    RoomTarget,
)
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.moderation.models import ContentKind
from app.domain.outings.errors import OUTING_NOT_FOUND
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.chat.tables import ChatMessageRow, ChatRoomRow
from app.infrastructure.events.tables import (
    AstronomicalEventRow,
    EventSubscriptionRow,
)
from app.infrastructure.outings.tables import OutingParticipantRow, OutingRow
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.persistence.moderation_queue import enqueue_statement
from app.infrastructure.users.tables import UserRow

_ROOM_FOREIGN_KEY = "fk_chat_messages_room_id_chat_rooms"


def _room(row: ChatRoomRow) -> ChatRoom:
    return ChatRoom(
        id=row.id,
        event_id=row.event_id,
        outing_id=row.outing_id,
        created_at=row.created_at,
    )


def _message(row: ChatMessageRow, author_name: str | None) -> ChatMessage:
    return ChatMessage(
        id=row.id,
        room_id=row.room_id,
        author=ChatAuthor(id=row.author_id, name=author_name),
        text=row.text,
        image_path=row.image_path,
        sent_at=row.sent_at,
        client_message_id=row.client_message_id,
        hidden=row.hidden_at is not None,
        moderation_status=ModerationStatus(row.moderation_status),
    )


def _with_author_name() -> Select[ChatMessageRow, str | None]:
    """Messages joined with the profile name of their author (one query)."""
    return select(ChatMessageRow, col(UserRow.display_name)).join(
        UserRow, col(UserRow.id) == col(ChatMessageRow.author_id)
    )


def _target_not_found(target: RoomTarget) -> NotFoundError:
    if target.kind == "event":
        return NotFoundError(EVENT_NOT_FOUND, f"Event {target.ref_id} does not exist")
    return NotFoundError(OUTING_NOT_FOUND, f"Outing {target.ref_id} does not exist")


class SqlChatRepository:
    """Chat rooms and messages stored in PostgreSQL (TG-450). Each call uses its
    own session."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def _target_exists(self, session: AsyncSession, target: RoomTarget) -> bool:
        if target.kind == "event":
            found = col(AstronomicalEventRow.id) == target.ref_id
        else:
            # A hidden outing (TG-740) is as if it did not exist: so is its room.
            found = (col(OutingRow.id) == target.ref_id) & col(OutingRow.hidden_at).is_(
                None
            )
        return bool(await session.scalar(select(exists().where(found))))

    async def require_target(self, target: RoomTarget) -> None:
        with database_errors():
            async with self._session_factory() as session:
                if not await self._target_exists(session, target):
                    raise _target_not_found(target)

    async def get_or_create_room(self, target: RoomTarget) -> ChatRoom:
        new_room = ChatRoom.create(target=target)
        # The room hangs from the event or from the outing: that unique column is
        # the conflict target and the lookup key.
        key = "event_id" if target.kind == "event" else "outing_id"
        # ON CONFLICT keeps the stored room, also when several requests insert
        # at once: only one of them gets a row back, the others read it.
        insert_room = (
            insert(ChatRoomRow)
            .values(
                id=new_room.id,
                event_id=new_room.event_id,
                outing_id=new_room.outing_id,
                created_at=new_room.created_at,
            )
            .on_conflict_do_nothing(index_elements=[key])
            .returning(ChatRoomRow)
        )
        find_room = select(ChatRoomRow).where(
            col(getattr(ChatRoomRow, key)) == target.ref_id
        )
        with database_errors():
            async with self._session_factory() as session:
                if not await self._target_exists(session, target):
                    raise _target_not_found(target)
                try:
                    created = await session.scalar(insert_room)
                    await session.commit()
                except IntegrityError:
                    # The target was deleted between the check and the insert.
                    await session.rollback()
                    raise _target_not_found(target) from None
                if created is not None:
                    return _room(created)
                return _room((await session.scalars(find_room)).one())

    async def find_by_client_id(
        self, author_id: uuid.UUID, client_message_id: uuid.UUID
    ) -> ChatMessage | None:
        # Served by the unique (author_id, client_message_id).
        statement = _with_author_name().where(
            col(ChatMessageRow.author_id) == author_id,
            col(ChatMessageRow.client_message_id) == client_message_id,
        )
        with database_errors():
            async with self._session_factory() as session:
                record = (await session.execute(statement)).one_or_none()
        return None if record is None else _message(record[0], record[1])

    async def add_message(self, message: ChatMessage) -> ChatMessage:
        # The conflict target is explicit: only a repeated idempotency key is
        # swallowed; a repeated id still fails on the primary key.
        statement = (
            insert(ChatMessageRow)
            .values(
                id=message.id,
                room_id=message.room_id,
                author_id=message.author.id,
                text=message.text,
                image_path=message.image_path,
                sent_at=message.sent_at,
                client_message_id=message.client_message_id,
                moderation_status=message.moderation_status,
            )
            .on_conflict_do_nothing(index_elements=["author_id", "client_message_id"])
            .returning(ChatMessageRow)
        )
        find_stored = _with_author_name().where(
            col(ChatMessageRow.author_id) == message.author.id,
            col(ChatMessageRow.client_message_id) == message.client_message_id,
        )
        with database_errors():
            try:
                async with self._session_factory() as session:
                    inserted = await session.scalar(statement)
                    if inserted is not None:
                        # Same transaction: a stored message is always queued;
                        # an idempotent resend is not queued again (TG-81).
                        await session.execute(
                            enqueue_statement(ContentKind.CHAT_MESSAGE, message.id, 1)
                        )
                    await session.commit()
                    if inserted is not None:
                        # This call stored it: the caller already has the name.
                        return _message(inserted, message.author.name)
                    # Conflict: a concurrent retry or an idempotent resend stored
                    # it first; that row is the result, with its profile name.
                    stored = (await session.execute(find_stored)).one()
                    return _message(stored[0], stored[1])
            except IntegrityError as exc:
                # Only the room foreign key means "room not found"; a repeated id,
                # the text CHECK or a missing author are other failures.
                if _ROOM_FOREIGN_KEY not in str(exc.orig):
                    raise
                raise NotFoundError(
                    CHAT_ROOM_NOT_FOUND, f"Room {message.room_id} does not exist"
                ) from None

    async def find_approved(
        self, message_id: uuid.UUID
    ) -> tuple[ChatMessage, RoomTarget] | None:
        statement = (
            select(ChatMessageRow, col(UserRow.display_name), ChatRoomRow)
            .join(UserRow, col(UserRow.id) == col(ChatMessageRow.author_id))
            .join(ChatRoomRow, col(ChatRoomRow.id) == col(ChatMessageRow.room_id))
            .outerjoin(OutingRow, col(OutingRow.id) == col(ChatRoomRow.outing_id))
            .where(
                col(ChatMessageRow.id) == message_id,
                col(ChatMessageRow.moderation_status) == ModerationStatus.APPROVED,
                col(ChatMessageRow.hidden_at).is_(None),
                col(OutingRow.hidden_at).is_(None),
            )
        )
        with database_errors():
            async with self._session_factory() as session:
                record = (await session.execute(statement)).one_or_none()
        if record is None:
            return None
        room = _room(record[2])
        return _message(record[0], record[1]), room.target

    async def member_ids(self, target: RoomTarget) -> list[uuid.UUID]:
        if target.kind == "event":
            statement = select(col(EventSubscriptionRow.user_id)).where(
                col(EventSubscriptionRow.event_id) == target.ref_id
            )
        else:
            statement = select(col(OutingParticipantRow.user_id)).where(
                col(OutingParticipantRow.outing_id) == target.ref_id
            )
        with database_errors():
            async with self._session_factory() as session:
                return list((await session.scalars(statement)).all())

    async def page(
        self,
        room_id: uuid.UUID,
        before: ChatCursor | None,
        limit: int,
        reader_id: uuid.UUID,
    ) -> ChatRepositoryPage:
        if limit < 1:
            raise ValueError("limit must be >= 1")
        # The index (room_id, sent_at DESC, id DESC) serves the room, the cursor
        # and the order; the moderation filter (TG-81) is checked on each row read.
        statement = select(ChatMessageRow).where(
            col(ChatMessageRow.room_id) == room_id,
            or_(
                col(ChatMessageRow.moderation_status) == ModerationStatus.APPROVED,
                col(ChatMessageRow.author_id) == reader_id,
            ),
        )
        if before is not None:
            statement = statement.where(
                tuple_(col(ChatMessageRow.sent_at), col(ChatMessageRow.id))
                < tuple_(before.sent_at, before.id)
            )
        statement = statement.order_by(
            col(ChatMessageRow.sent_at).desc(), col(ChatMessageRow.id).desc()
        ).limit(limit + 1)
        with database_errors():
            async with self._session_factory() as session:
                rows = list((await session.scalars(statement)).all())
                names: dict[uuid.UUID, str | None] = {}
                if rows:
                    # One more query by primary key for the (at most ``limit``)
                    # distinct authors of the page: never one query per message.
                    names_statement = select(
                        col(UserRow.id), col(UserRow.display_name)
                    ).where(
                        col(UserRow.id).in_({row.author_id for row in rows[:limit]})
                    )
                    names = dict(
                        (await session.execute(names_statement)).tuples().all()
                    )
        messages = [_message(row, names.get(row.author_id)) for row in rows[:limit]]
        next_cursor = (
            ChatCursor(sent_at=messages[-1].sent_at, id=messages[-1].id)
            if len(rows) > limit
            else None
        )
        return ChatRepositoryPage(messages=messages, next_cursor=next_cursor)

    async def list_rooms_of(self, user_id: uuid.UUID) -> list[ChatRoomSummary]:
        # One query: the rooms of the events the user follows and of the outings she
        # takes part in and, per room, its latest message through a LATERAL that
        # reads the history index.
        last = (
            select(ChatMessageRow)
            .where(
                col(ChatMessageRow.room_id) == col(ChatRoomRow.id),
                or_(
                    col(ChatMessageRow.moderation_status) == ModerationStatus.APPROVED,
                    col(ChatMessageRow.author_id) == user_id,
                ),
            )
            .order_by(col(ChatMessageRow.sent_at).desc(), col(ChatMessageRow.id).desc())
            .limit(1)
            .lateral("last_message")
        )
        # The source is the rooms of the user, found from her subscriptions and
        # participations (PK/FK indexes), not a filter over every room. Aliases
        # keep the subqueries from correlating with the outer ``chat_rooms``.
        event_rooms, outing_rooms = aliased(ChatRoomRow), aliased(ChatRoomRow)
        own_rooms = union_all(
            select(col(event_rooms.id))
            .join(
                EventSubscriptionRow,
                col(EventSubscriptionRow.event_id) == col(event_rooms.event_id),
            )
            .where(col(EventSubscriptionRow.user_id) == user_id),
            select(col(outing_rooms.id))
            .join(
                OutingParticipantRow,
                col(OutingParticipantRow.outing_id) == col(outing_rooms.outing_id),
            )
            .join(OutingRow, col(OutingRow.id) == col(outing_rooms.outing_id))
            .where(
                col(OutingParticipantRow.user_id) == user_id,
                col(OutingRow.hidden_at).is_(None),  # TG-740
            ),
        )
        statement = (
            select(
                col(ChatRoomRow.id).label("room_id"),
                col(ChatRoomRow.event_id).label("event_id"),
                col(ChatRoomRow.outing_id).label("outing_id"),
                col(ChatRoomRow.created_at).label("room_created_at"),
                last.c.id.label("message_id"),
                last.c.author_id.label("author_id"),
                col(UserRow.display_name).label("author_name"),
                last.c.text.label("text"),
                last.c.image_path.label("image_path"),
                last.c.sent_at.label("sent_at"),
                last.c.client_message_id.label("client_message_id"),
                last.c.hidden_at.label("hidden_at"),
                last.c.moderation_status.label("moderation_status"),
            )
            .select_from(ChatRoomRow)
            .outerjoin(last, true())
            .outerjoin(UserRow, col(UserRow.id) == last.c.author_id)
            .where(col(ChatRoomRow.id).in_(own_rooms))
            .order_by(
                last.c.sent_at.desc().nulls_last(),
                col(ChatRoomRow.created_at).desc(),
                col(ChatRoomRow.id).desc(),
            )
        )
        with database_errors():
            async with self._session_factory() as session:
                rows = (await session.execute(statement)).all()
        return [
            ChatRoomSummary(
                room=ChatRoom(
                    id=row.room_id,
                    event_id=row.event_id,
                    outing_id=row.outing_id,
                    created_at=row.room_created_at,
                ),
                last_message=(
                    None
                    if row.message_id is None
                    else ChatMessage(
                        id=row.message_id,
                        room_id=row.room_id,
                        author=ChatAuthor(id=row.author_id, name=row.author_name),
                        text=row.text,
                        image_path=row.image_path,
                        sent_at=row.sent_at,
                        client_message_id=row.client_message_id,
                        hidden=row.hidden_at is not None,
                        moderation_status=ModerationStatus(row.moderation_status),
                    )
                ),
            )
            for row in rows
        ]
