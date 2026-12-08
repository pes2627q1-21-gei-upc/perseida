"""The posts as the moderation worker sees them (TG-81, 4/8)."""

from pydantic import AwareDatetime
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentOutcome, ModerationTarget, QueueItem
from app.domain.posts.models import Post
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.infrastructure.persistence.moderation_review import open_review_statement
from app.infrastructure.posts.mapping import revision_status, revision_text, to_domain
from app.infrastructure.posts.tables import PostRow

_IN_REVIEW = ModerationStatus.IN_REVIEW


def _in_review(post: Post) -> bool:
    """Whether the post itself or its revision waits for a moderator."""
    revision = post.pending_revision
    if revision is not None:
        return revision.status is _IN_REVIEW
    return post.moderation_status is _IN_REVIEW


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
            row = (
                await session.execute(
                    select(PostRow)
                    .where(col(PostRow.id) == item.content_id)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if row is None:
                return
            before = to_domain(row, author_name=None)
            post = before.apply_verdict(item.version, verdict, now=now)
            # The version condition repeats what the lock already guarantees
            # (decision of the review of task 3/8).
            await session.execute(
                update(PostRow)
                .where(
                    col(PostRow.id) == item.content_id,
                    col(PostRow.version) == item.version,
                )
                .values(
                    moderation_status=post.moderation_status.value,
                    text=post.text,
                    edited_at=post.edited_at,
                    pending_revision_text=revision_text(post),
                    pending_revision_status=revision_status(post),
                )
                .execution_options(synchronize_session=False)
            )
            # Only a version that waited and now waits for a moderator.
            if before.awaiting_verdict and _in_review(post):
                await session.execute(open_review_statement(item, now, category))

    async def outcome(self, item: QueueItem) -> ContentOutcome | None:
        async with self._session_factory() as session:
            row = await session.get(PostRow, item.content_id)
        # Same version criterion as ``load``: a verdict of an older version is not
        # the one of the content as it is now.
        if row is None or row.version != item.version:
            return None
        post = to_domain(row, author_name=None)
        revision = post.pending_revision
        status = revision.status if revision else post.moderation_status
        return ContentOutcome(author_id=post.author.id, status=status)
