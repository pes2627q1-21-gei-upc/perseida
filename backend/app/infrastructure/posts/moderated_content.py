"""The posts as the moderation worker (TG-81, 4/8) and the human review (TG-812) see
them."""

import uuid
from typing import Any

from pydantic import AwareDatetime
from sqlalchemy import Select, and_, case, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import (
    ContentOutcome,
    ModeratedRef,
    ModerationTarget,
    QueueItem,
)
from app.domain.posts.models import Post
from app.domain.shared.errors import ConflictError
from app.domain.shared.moderation import (
    MODERATION_REVIEW_CONFLICT,
    ModerationStatus,
    ReviewDecision,
    Verdict,
)
from app.infrastructure.persistence.moderation_review import open_review_statement
from app.infrastructure.posts.mapping import revision_status, revision_text, to_domain
from app.infrastructure.posts.tables import PostRow


async def _locked(session: AsyncSession, post_id: uuid.UUID) -> PostRow | None:
    return (
        await session.execute(
            select(PostRow).where(col(PostRow.id) == post_id).with_for_update()
        )
    ).scalar_one_or_none()


async def _save_moderation(session: AsyncSession, post: Post) -> None:
    """Write what a verdict or a decision may change, over a locked row."""
    # The version condition repeats what the lock already guarantees (decision of
    # the review of task 3/8).
    await session.execute(
        update(PostRow)
        .where(col(PostRow.id) == post.id, col(PostRow.version) == post.version)
        .values(
            moderation_status=post.moderation_status.value,
            text=post.text,
            edited_at=post.edited_at,
            pending_revision_text=revision_text(post),
            pending_revision_status=revision_status(post),
        )
        .execution_options(synchronize_session=False)
    )


def _effective_status(post: Post) -> ModerationStatus:
    revision = post.pending_revision
    return revision.status if revision else post.moderation_status


class SqlModeratedPosts:
    """Implements ``ModeratedContent`` over posts and their pending revisions.

    A hidden post (TG-740) is moderated as any other: both states are
    independent.
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        async with self._session_factory() as session:
            row = await session.get(PostRow, item.content_id)
        if row is None or row.version != item.version:
            return None
        post = to_domain(row, author_name=None)
        if not post.awaiting_verdict:
            return None
        if post.pending_revision is not None:
            # An edit changes only the text: the image was moderated with the post.
            return ModerationTarget(text=post.pending_revision.text)
        return ModerationTarget(text=post.text, image_path=post.image_path)

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: AwareDatetime,
        category: str | None = None,
    ) -> None:
        async with self._session_factory() as session, session.begin():
            # Read again under lock: an edit made after ``load`` is never undone.
            row = await _locked(session, item.content_id)
            if row is None:
                return
            before = to_domain(row, author_name=None)
            post = before.apply_verdict(item.version, verdict, now=now)
            # ``apply_verdict`` keeps the post of another version as it is: nothing
            # to write.
            if post.version == item.version:
                await _save_moderation(session, post)
            # Only a version that waited and now waits for a moderator.
            if before.awaiting_verdict and post.awaiting_review:
                await session.execute(open_review_statement(item, now, category))

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        async with self._session_factory() as session:
            row = await session.get(PostRow, ref.content_id)
        # Same version criterion as ``load``: a verdict of an older version is not
        # the one of the content as it is now.
        if row is None or row.version != ref.version:
            return None
        post = to_domain(row, author_name=None)
        return ContentOutcome(author_id=post.author.id, status=_effective_status(post))


class ReviewablePosts:
    """Implements ``ReviewableContent`` over posts and their pending revisions
    (TG-812). A hidden post (TG-740) is reviewed as any other."""

    def in_review(self) -> Select[*tuple[Any, ...]]:
        in_review = ModerationStatus.IN_REVIEW.value
        # The SQL form of ``Post.awaiting_review``.
        return select(
            col(PostRow.id).label("content_id"),
            col(PostRow.version).label("version"),
            func.coalesce(col(PostRow.pending_revision_text), col(PostRow.text)).label(
                "content_text"
            ),
            col(PostRow.user_id).label("author_id"),
            col(PostRow.pending_revision_text).is_not(None).label("is_edit"),
            case(
                (col(PostRow.pending_revision_text).is_(None), col(PostRow.image_path)),
                else_=None,
            ).label("image_path"),
        ).where(
            or_(
                col(PostRow.pending_revision_status) == in_review,
                and_(
                    col(PostRow.pending_revision_status).is_(None),
                    col(PostRow.moderation_status) == in_review,
                ),
            )
        )

    async def decide(
        self,
        session: AsyncSession,
        content_id: uuid.UUID,
        version: int,
        decision: ReviewDecision,
        *,
        now: AwareDatetime,
    ) -> ModerationStatus:
        row = await _locked(session, content_id)
        if row is None:
            raise ConflictError(
                MODERATION_REVIEW_CONFLICT, "The reviewed post does not exist"
            )
        post = to_domain(row, author_name=None).resolve_review(
            version, decision, now=now
        )
        await _save_moderation(session, post)
        return _effective_status(post)
