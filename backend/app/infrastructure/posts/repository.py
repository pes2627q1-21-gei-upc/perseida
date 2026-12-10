import uuid
from datetime import datetime

from sqlalchemy import Select, delete, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import (
    Post,
    PostAuthor,
    PostCursor,
    PostRepositoryPage,
    PostRevision,
)
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.last_write_wins import STALE_WRITE
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.persistence.moderation_queue import enqueue_statement
from app.infrastructure.posts.tables import PostRow
from app.infrastructure.users.tables import UserRow


def _to_domain(row: PostRow, author_name: str | None) -> Post:
    revision = None
    if row.pending_revision_text is not None and row.pending_revision_status:
        revision = PostRevision(
            text=row.pending_revision_text,
            status=ModerationStatus(row.pending_revision_status),
        )
    return Post(
        id=row.id,
        event_id=row.event_id,
        author=PostAuthor(id=row.user_id, name=author_name),
        text=row.text,
        created_at=row.created_at,
        edited_at=row.edited_at,
        # NOT NULL in the table; a row built without it gets the value the
        # migration gave the stored posts, COALESCE(edited_at, created_at).
        updated_at=row.updated_at or row.edited_at or row.created_at,
        client_id=row.client_id,
        image_path=row.image_path,
        moderation_status=ModerationStatus(row.moderation_status),
        version=row.version,
        pending_revision=revision,
    )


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
        current=_to_domain(record[0], record[1]),
    )


async def _enqueue_if_awaiting(session: AsyncSession, post: Post) -> None:
    # Same transaction as the post: saved content is never left out of the queue.
    if post.awaiting_verdict:
        await session.execute(
            enqueue_statement(ContentKind.POST, post.id, post.version)
        )


def _revision_text(post: Post) -> str | None:
    return post.pending_revision.text if post.pending_revision else None


def _revision_status(post: Post) -> str | None:
    return post.pending_revision.status.value if post.pending_revision else None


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
                pending_revision_text=_revision_text(post),
                pending_revision_status=_revision_status(post),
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
        return _to_domain(stored[0], stored[1])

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
            return _to_domain(row, display_name)

    async def update(self, post: Post) -> Post:
        # Last-write-wins inside the UPDATE (TG-66): a concurrent write waits for
        # the row lock and then checks the condition against the new row.
        statement = (
            update(PostRow)
            .where(
                col(PostRow.id) == post.id,
                col(PostRow.updated_at) <= post.updated_at,
            )
            .values(
                text=post.text,
                edited_at=post.edited_at,
                updated_at=post.updated_at,
                moderation_status=post.moderation_status,
                version=post.version,
                pending_revision_text=_revision_text(post),
                pending_revision_status=_revision_status(post),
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
    ) -> PostRepositoryPage:
        # A hidden post (TG-740) leaves the list of its event.
        stmt = _with_author_name().where(
            col(PostRow.event_id) == event_id, col(PostRow.hidden_at).is_(None)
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
        posts = [_to_domain(rec[0], rec[1]) for rec in slice_records]
        next_cursor = None
        if has_more and posts:
            last = posts[-1]
            next_cursor = PostCursor(created_at=last.created_at, id=last.id)
        return PostRepositoryPage(posts=posts, next_cursor=next_cursor)
