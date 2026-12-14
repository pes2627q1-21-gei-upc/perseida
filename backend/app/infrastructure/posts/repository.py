import uuid
from datetime import datetime

from sqlalchemy import (
    ColumnElement,
    Row,
    Select,
    and_,
    delete,
    exists,
    func,
    literal,
    or_,
    select,
    tuple_,
    update,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import (
    CommentCursor,
    CommentRepositoryPage,
    Post,
    PostComment,
    PostCursor,
    PostEventTag,
    PostLikeResult,
    PostRepositoryPage,
)
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.last_write_wins import STALE_WRITE
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.persistence.errors import database_session
from app.infrastructure.persistence.moderation_queue import enqueue_statement
from app.infrastructure.posts.mapping import (
    comment_to_domain,
    revision_status,
    revision_text,
    to_domain,
)
from app.infrastructure.posts.tables import PostCommentRow, PostLikeRow, PostRow
from app.infrastructure.users.tables import UserRow

type _PostRecord = Row[PostRow, str | None, str | None, int, bool, int]
type _PostSelect = Select[PostRow, str | None, str | None, int, bool, int]

FOREIGN_KEY_VIOLATION = "23503"


def _likes_count_subquery() -> ColumnElement[int]:
    return (
        select(func.count())
        .select_from(PostLikeRow)
        .where(col(PostLikeRow.post_id) == col(PostRow.id))
        .correlate(PostRow)
        .scalar_subquery()
    )


def _liked_by_me_subquery(reader_id: uuid.UUID) -> ColumnElement[bool]:
    return exists().where(
        col(PostLikeRow.post_id) == col(PostRow.id),
        col(PostLikeRow.user_id) == reader_id,
    )


def _comments_count_subquery() -> ColumnElement[int]:
    return (
        select(func.count())
        .select_from(PostCommentRow)
        .where(col(PostCommentRow.post_id) == col(PostRow.id))
        .correlate(PostRow)
        .scalar_subquery()
    )


def _with_details(*, reader_id: uuid.UUID | None = None) -> _PostSelect:
    liked_expr: ColumnElement[bool] = (
        _liked_by_me_subquery(reader_id) if reader_id is not None else literal(False)
    )
    return (
        select(
            PostRow,
            col(UserRow.display_name),
            col(AstronomicalEventRow.title),
            _likes_count_subquery().label("likes_count"),
            liked_expr.label("liked_by_me"),
            _comments_count_subquery().label("comments_count"),
        )
        .join(UserRow, col(PostRow.user_id) == col(UserRow.id))
        .outerjoin(
            AstronomicalEventRow,
            col(PostRow.event_id) == col(AstronomicalEventRow.id),
        )
    )


def _record_to_domain(record: _PostRecord) -> Post:
    return to_domain(
        record[0],
        record[1],
        event_title=record[2],
        likes_count=int(record[3]),
        liked_by_me=bool(record[4]),
        comments_count=int(record[5]),
    )


def _by_client_id(
    author_id: uuid.UUID,
    client_id: uuid.UUID,
    *,
    reader_id: uuid.UUID | None = None,
) -> _PostSelect:
    # Served by the unique (user_id, client_id).
    return _with_details(reader_id=reader_id).where(
        col(PostRow.user_id) == author_id, col(PostRow.client_id) == client_id
    )


async def _not_written(
    session: AsyncSession,
    post_id: uuid.UUID,
    *,
    reader_id: uuid.UUID | None = None,
) -> Exception:
    """The error of a conditional write that touched no row: the post is newer
    (with its stored state) or it does not exist."""
    record = (
        await session.execute(
            _with_details(reader_id=reader_id).where(col(PostRow.id) == post_id)
        )
    ).first()
    if record is None:
        return NotFoundError(POST_NOT_FOUND, f"Post {post_id} does not exist")
    return StaleWriteError(
        STALE_WRITE,
        "The post was changed after this write",
        current=_record_to_domain(record),
    )


async def _enqueue_if_awaiting(session: AsyncSession, post: Post) -> None:
    # Same transaction as the post: saved content is never left out of the queue.
    if post.awaiting_verdict:
        await session.execute(
            enqueue_statement(ContentKind.POST, post.id, post.version)
        )


async def _attach_event_tag(session: AsyncSession, post: Post) -> Post:
    if post.event_id is None or post.event is not None:
        return post
    title = await session.scalar(
        select(col(AstronomicalEventRow.title)).where(
            col(AstronomicalEventRow.id) == post.event_id
        )
    )
    if title is None:
        return post
    return post.model_copy(
        update={"event": PostEventTag(id=post.event_id, title=title)}
    )


class SqlPostRepository:
    """PostgreSQL storage of community posts with cursor pagination and joins."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def create(self, post: Post) -> Post:
        # The conflict target is explicit: only a repeated (author, client_id) is
        # swallowed (a NULL client_id never conflicts); a repeated id still fails.
        statement = (
            insert(PostRow)
            .values(
                id=post.id,
                event_id=post.event_id,
                user_id=post.author.id,
                text=post.text,
                created_at=post.created_at,
                edited_at=post.edited_at,
                updated_at=post.updated_at,
                client_id=post.client_id,
                image_path=post.image_path,
                moderation_status=post.moderation_status,
                version=post.version,
                pending_revision_text=revision_text(post),
                pending_revision_status=revision_status(post),
            )
            .on_conflict_do_nothing(index_elements=["user_id", "client_id"])
            .returning(col(PostRow.id))
        )
        async with self._session_factory() as session, session.begin():
            inserted = await session.scalar(statement)
            if inserted is not None:
                await _enqueue_if_awaiting(session, post)
            if inserted is not None or post.client_id is None:
                return await _attach_event_tag(session, post)
            # Conflict: a resend or a concurrent create stored it first.
            stored = (
                await session.execute(
                    _by_client_id(
                        post.author.id, post.client_id, reader_id=post.author.id
                    )
                )
            ).one()
        return _record_to_domain(stored)

    async def get_by_id(
        self, post_id: uuid.UUID, *, reader_id: uuid.UUID | None = None
    ) -> Post | None:
        stmt = _with_details(reader_id=reader_id).where(
            col(PostRow.id) == post_id, col(PostRow.hidden_at).is_(None)
        )
        async with self._session_factory() as session:
            result = await session.execute(stmt)
            record = result.first()
            if record is None:
                return None
            return _record_to_domain(record)

    async def update(self, post: Post, *, expected_version: int) -> Post:
        # Last-write-wins (TG-66) and compare-and-swap on the version the edit was
        # made from (TG-81), both inside the UPDATE: a concurrent write waits for
        # the row lock and then checks the conditions against the new row. Without
        # the version, two edits of version v would both write v + 1 and the queue
        # would keep one item for two texts.
        # Concurrent moderation resolution (TG-812) changes moderation_status (or
        # promotes pending_revision_text into text) without bumping version or
        # updated_at, so edits (version > expected_version) guard against that too;
        # verdict writes on the same version do not.
        conditions: list[ColumnElement[bool]] = [
            col(PostRow.id) == post.id,
            col(PostRow.updated_at) <= post.updated_at,
            col(PostRow.version) == expected_version,
        ]
        if post.version > expected_version:
            if post.moderation_status is ModerationStatus.PENDING:
                conditions.append(
                    col(PostRow.moderation_status).in_(
                        (
                            ModerationStatus.PENDING.value,
                            ModerationStatus.IN_REVIEW.value,
                        )
                    )
                )
            else:
                conditions.append(
                    and_(
                        col(PostRow.moderation_status) == post.moderation_status.value,
                        col(PostRow.text) == post.text,
                    )
                )
        statement = (
            update(PostRow)
            .where(*conditions)
            .values(
                text=post.text,
                edited_at=post.edited_at,
                updated_at=post.updated_at,
                moderation_status=post.moderation_status,
                version=post.version,
                pending_revision_text=revision_text(post),
                pending_revision_status=revision_status(post),
            )
            .returning(col(PostRow.id))
        )
        async with self._session_factory() as session, session.begin():
            if await session.scalar(statement) is None:
                raise await _not_written(session, post.id, reader_id=post.author.id)
            await _enqueue_if_awaiting(session, post)
        return post

    async def delete(self, post_id: uuid.UUID, *, at: datetime | None = None) -> None:
        statement = delete(PostRow).where(col(PostRow.id) == post_id)
        if at is None:
            async with self._session_factory() as session, session.begin():
                await session.execute(statement)
            return
        # Last-write-wins inside the DELETE (TG-66).
        conditional = statement.where(col(PostRow.updated_at) <= at).returning(
            col(PostRow.id)
        )
        async with self._session_factory() as session, session.begin():
            if await session.scalar(conditional) is None:
                raise await _not_written(session, post_id)

    async def _list_page(
        self,
        stmt: _PostSelect,
        *,
        before: PostCursor | None,
        limit: int,
    ) -> PostRepositoryPage:
        if before is not None:
            stmt = stmt.where(
                tuple_(col(PostRow.created_at), col(PostRow.id))
                < tuple_(before.created_at, before.id)
            )
        stmt = stmt.order_by(
            col(PostRow.created_at).desc(), col(PostRow.id).desc()
        ).limit(limit + 1)

        async with self._session_factory() as session:
            records = (await session.execute(stmt)).all()

        has_more = len(records) > limit
        posts = [_record_to_domain(rec) for rec in records[:limit]]
        next_cursor = None
        if has_more and posts:
            last = posts[-1]
            next_cursor = PostCursor(created_at=last.created_at, id=last.id)
        return PostRepositoryPage(posts=posts, next_cursor=next_cursor)

    async def list_by_event(
        self,
        event_id: uuid.UUID,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostRepositoryPage:
        # A hidden post (TG-740) leaves the list of its event; the others only see
        # the approved ones (TG-81).
        stmt = _with_details(reader_id=reader_id).where(
            col(PostRow.event_id) == event_id,
            col(PostRow.hidden_at).is_(None),
            or_(
                col(PostRow.moderation_status) == ModerationStatus.APPROVED,
                col(PostRow.user_id) == reader_id,
            ),
        )
        return await self._list_page(stmt, before=before, limit=limit)

    async def list_feed(
        self,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostRepositoryPage:
        stmt = _with_details(reader_id=reader_id).where(
            col(PostRow.hidden_at).is_(None),
            or_(
                col(PostRow.moderation_status) == ModerationStatus.APPROVED,
                col(PostRow.user_id) == reader_id,
            ),
        )
        return await self._list_page(stmt, before=before, limit=limit)


class SqlPostLikeRepository:
    """PostgreSQL storage of post likes (TG-859)."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def _count(self, session: AsyncSession, post_id: uuid.UUID) -> int:
        stmt = (
            select(func.count())
            .select_from(PostLikeRow)
            .where(col(PostLikeRow.post_id) == post_id)
        )
        return int((await session.execute(stmt)).scalar_one())

    async def add(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        stmt = (
            insert(PostLikeRow)
            .values(post_id=post_id, user_id=user_id)
            .on_conflict_do_nothing(index_elements=["post_id", "user_id"])
        )
        try:
            async with (
                database_session(self._session_factory) as session,
                session.begin(),
            ):
                await session.execute(stmt)
                count = await self._count(session, post_id)
        except IntegrityError as exc:
            if getattr(exc.orig, "sqlstate", None) != FOREIGN_KEY_VIOLATION:
                raise
            raise NotFoundError(
                POST_NOT_FOUND, f"Post {post_id} does not exist"
            ) from exc
        return PostLikeResult(likes_count=count, liked_by_me=True)

    async def remove(self, post_id: uuid.UUID, user_id: uuid.UUID) -> PostLikeResult:
        stmt = delete(PostLikeRow).where(
            col(PostLikeRow.post_id) == post_id,
            col(PostLikeRow.user_id) == user_id,
        )
        async with database_session(self._session_factory) as session, session.begin():
            await session.execute(stmt)
            count = await self._count(session, post_id)
        return PostLikeResult(likes_count=count, liked_by_me=False)


class SqlPostCommentRepository:
    """PostgreSQL storage of comments on community posts (TG-859)."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def create(self, comment: PostComment) -> PostComment:
        stmt = insert(PostCommentRow).values(
            id=comment.id,
            post_id=comment.post_id,
            user_id=comment.author.id,
            text=comment.text,
            created_at=comment.created_at,
        )
        try:
            async with (
                database_session(self._session_factory) as session,
                session.begin(),
            ):
                await session.execute(stmt)
        except IntegrityError as exc:
            if getattr(exc.orig, "sqlstate", None) != FOREIGN_KEY_VIOLATION:
                raise
            raise NotFoundError(
                POST_NOT_FOUND, f"Post {comment.post_id} does not exist"
            ) from exc
        return comment

    async def get_by_id(self, comment_id: uuid.UUID) -> PostComment | None:
        stmt = (
            select(PostCommentRow, col(UserRow.display_name))
            .join(UserRow, col(PostCommentRow.user_id) == col(UserRow.id))
            .where(col(PostCommentRow.id) == comment_id)
        )
        async with database_session(self._session_factory) as session:
            record = (await session.execute(stmt)).first()
            if record is None:
                return None
            return comment_to_domain(record[0], record[1])

    async def delete(self, comment_id: uuid.UUID) -> None:
        stmt = delete(PostCommentRow).where(col(PostCommentRow.id) == comment_id)
        async with database_session(self._session_factory) as session, session.begin():
            await session.execute(stmt)

    async def list_by_post(
        self,
        post_id: uuid.UUID,
        *,
        before: CommentCursor | None = None,
        limit: int = 20,
    ) -> CommentRepositoryPage:
        stmt = (
            select(PostCommentRow, col(UserRow.display_name))
            .join(UserRow, col(PostCommentRow.user_id) == col(UserRow.id))
            .where(col(PostCommentRow.post_id) == post_id)
        )
        if before is not None:
            stmt = stmt.where(
                tuple_(col(PostCommentRow.created_at), col(PostCommentRow.id))
                < tuple_(before.created_at, before.id)
            )
        stmt = stmt.order_by(
            col(PostCommentRow.created_at).desc(), col(PostCommentRow.id).desc()
        ).limit(limit + 1)

        async with database_session(self._session_factory) as session:
            records = (await session.execute(stmt)).all()

        has_more = len(records) > limit
        comments = [comment_to_domain(rec[0], rec[1]) for rec in records[:limit]]
        next_cursor = None
        if has_more and comments:
            last = comments[-1]
            next_cursor = CommentCursor(created_at=last.created_at, id=last.id)
        return CommentRepositoryPage(comments=comments, next_cursor=next_cursor)
