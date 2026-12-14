import uuid
from datetime import datetime

from sqlalchemy import ColumnElement, Select, and_, delete, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import (
    Post,
    PostCursor,
    PostRepositoryPage,
)
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.last_write_wins import STALE_WRITE
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.persistence.moderation_queue import enqueue_statement
from app.infrastructure.posts.mapping import revision_status, revision_text, to_domain
from app.infrastructure.posts.tables import PostRow
from app.infrastructure.users.tables import UserRow


def _with_author_name() -> Select[PostRow, str | None]:
    return select(PostRow, col(UserRow.display_name)).join(
        UserRow, col(PostRow.user_id) == col(UserRow.id)
    )


def _by_client_id(
    author_id: uuid.UUID, client_id: uuid.UUID
) -> Select[PostRow, str | None]:
    # Served by the unique (user_id, client_id).
    return _with_author_name().where(
        col(PostRow.user_id) == author_id, col(PostRow.client_id) == client_id
    )


async def _not_written(session: AsyncSession, post_id: uuid.UUID) -> Exception:
    """The error of a conditional write that touched no row: the post is newer
    (with its stored state) or it does not exist."""
    record = (
        await session.execute(_with_author_name().where(col(PostRow.id) == post_id))
    ).first()
    if record is None:
        return NotFoundError(POST_NOT_FOUND, f"Post {post_id} does not exist")
    return StaleWriteError(
        STALE_WRITE,
        "The post was changed after this write",
        current=to_domain(record[0], record[1]),
    )


async def _enqueue_if_awaiting(session: AsyncSession, post: Post) -> None:
    # Same transaction as the post: saved content is never left out of the queue.
    if post.awaiting_verdict:
        await session.execute(
            enqueue_statement(ContentKind.POST, post.id, post.version)
        )


class SqlPostRepository:
    """PostgreSQL storage of event posts with cursor pagination and joins for author."""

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
                return post
            # Conflict: a resend or a concurrent create stored it first.
            stored = (
                await session.execute(_by_client_id(post.author.id, post.client_id))
            ).one()
        return to_domain(stored[0], stored[1])

    async def get_by_id(self, post_id: uuid.UUID) -> Post | None:
        stmt = _with_author_name().where(
            col(PostRow.id) == post_id, col(PostRow.hidden_at).is_(None)
        )
        async with self._session_factory() as session:
            result = await session.execute(stmt)
            record = result.first()
            if record is None:
                return None
            row, display_name = record
            return to_domain(row, display_name)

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
                raise await _not_written(session, post.id)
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
        stmt = _with_author_name().where(
            col(PostRow.event_id) == event_id,
            col(PostRow.hidden_at).is_(None),
            or_(
                col(PostRow.moderation_status) == ModerationStatus.APPROVED,
                col(PostRow.user_id) == reader_id,
            ),
        )
        if before is not None:
            # Row comparison: PostgreSQL uses it as an index condition on
            # ix_posts_event_id_created_at_id, so deep pages do not scan the rest.
            stmt = stmt.where(
                tuple_(col(PostRow.created_at), col(PostRow.id))
                < tuple_(before.created_at, before.id)
            )
        stmt = stmt.order_by(
            col(PostRow.created_at).desc(), col(PostRow.id).desc()
        ).limit(limit + 1)

        async with self._session_factory() as session:
            result = await session.execute(stmt)
            records = result.all()

        has_more = len(records) > limit
        slice_records = records[:limit]
        posts = [to_domain(rec[0], rec[1]) for rec in slice_records]
        next_cursor = None
        if has_more and posts:
            last = posts[-1]
            next_cursor = PostCursor(created_at=last.created_at, id=last.id)
        return PostRepositoryPage(posts=posts, next_cursor=next_cursor)

    async def list_feed(
        self,
        *,
        before: PostCursor | None = None,
        limit: int = 20,
        reader_id: uuid.UUID,
    ) -> PostRepositoryPage:
        stmt = _with_author_name().where(
            col(PostRow.hidden_at).is_(None),
            or_(
                col(PostRow.moderation_status) == ModerationStatus.APPROVED,
                col(PostRow.user_id) == reader_id,
            ),
        )
        if before is not None:
            stmt = stmt.where(
                tuple_(col(PostRow.created_at), col(PostRow.id))
                < tuple_(before.created_at, before.id)
            )
        stmt = stmt.order_by(
            col(PostRow.created_at).desc(), col(PostRow.id).desc()
        ).limit(limit + 1)

        async with self._session_factory() as session:
            result = await session.execute(stmt)
            records = result.all()

        has_more = len(records) > limit
        slice_records = records[:limit]
        posts = [to_domain(rec[0], rec[1]) for rec in slice_records]
        next_cursor = None
        if has_more and posts:
            last = posts[-1]
            next_cursor = PostCursor(created_at=last.created_at, id=last.id)
        return PostRepositoryPage(posts=posts, next_cursor=next_cursor)
