"""Content in review for the tests of ``SqlModerationReviews`` (TG-812, task 2/5).

The content is created through its repositories and sent to review the way the
worker does it (``apply`` of a flagged verdict), on the database of
``test_moderated_content``. Every SQL statement is literal: table names never come
from a variable.
"""

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text

from app.domain.moderation.models import (
    ContentKind,
    ModeratedRef,
    ResolvedReview,
    ReviewCursor,
    ReviewItem,
)
from app.domain.shared.moderation import ModerationStatus, ReviewDecision
from app.infrastructure.moderation.review_repository import SqlModerationReviews
from app.main import build_moderation_reviews
from tests.integration.moderation.test_moderated_content import (  # noqa: F401
    CHAT,
    DELETE_CONTENT,
    DIRECT,
    FLAGGED,
    PENDING,
    POST,
    PREFIX,
    Env,
    _item,
    _message,
    _post,
    _user,
    _with_revision,
    env,
)

# What can be in review: the three kinds of content and the edit of a post.
TARGETS = ("post", "revision", "chat_message", "direct_message")
KIND = {
    "post": POST,
    "revision": POST,
    "chat_message": CHAT,
    "direct_message": DIRECT,
}
CATEGORY = "categoria-sintetica"
# Far in the future: the page after ``START`` only has the reviews of the test.
FLAGGED_AT = datetime(2100, 1, 1, 12, 0, tzinfo=UTC)
START = ReviewCursor(flagged_at=FLAGGED_AT - timedelta(days=1), id=0)
RESOLVED_AT = datetime(2100, 2, 1, 9, 30, tzinfo=UTC)
# When the dispatcher closed the outbox entry of a direct message in review.
CLOSED_AT = datetime(2100, 1, 2, 8, 0, tzinfo=UTC)
ORIGIN = "connexio-sintetica"

REVIEW_ID = text(
    "SELECT id FROM moderation_review WHERE content_id = :id AND version = :version"
)
REVIEW_ROW = text("SELECT * FROM moderation_review WHERE id = :id")
OUTBOX_ROW = text("SELECT * FROM direct_message_outbox WHERE message_id = :id")
CONTENT_ROW = {
    POST: text("SELECT * FROM posts WHERE id = :id"),
    CHAT: text("SELECT * FROM chat_messages WHERE id = :id"),
    DIRECT: text("SELECT * FROM direct_messages WHERE id = :id"),
}
AUTHOR_AND_TEXT = {
    "post": text("SELECT user_id, text FROM posts WHERE id = :id"),
    "revision": text("SELECT user_id, pending_revision_text FROM posts WHERE id = :id"),
    "chat_message": text("SELECT author_id, text FROM chat_messages WHERE id = :id"),
    "direct_message": text(
        "SELECT sender_id, text FROM direct_messages WHERE id = :id"
    ),
}
CLOSE_OUTBOX = text(
    "UPDATE direct_message_outbox SET delivered_at = :at, attempts = 3,"
    " origin = :origin WHERE message_id = :id"
)
DELETE_OWN_BLOCKS = text(
    "DELETE FROM user_blocks WHERE blocker_id IN"
    " (SELECT id FROM users WHERE email LIKE :prefix)"
)


@pytest.fixture
async def ctx(env: Env) -> AsyncIterator[Env]:  # noqa: F811
    """``env``, removing first on exit the blocks between its users."""
    try:
        yield env
    finally:
        await env.execute(DELETE_OWN_BLOCKS, prefix=f"{PREFIX}-%")


def reviews_of(context: Env) -> SqlModerationReviews:
    """The adapter under test, composed as the application does."""
    return build_moderation_reviews(context.sessions)


@dataclass(frozen=True)
class InReview:
    """A content version in review and its review."""

    target: str
    kind: ContentKind
    content_id: uuid.UUID
    version: int
    review_id: int
    author_id: uuid.UUID
    text: str
    flagged_at: datetime
    category: str | None
    image_path: str | None = None

    @property
    def item(self) -> ReviewItem:
        """How the queue shows it; the authors of the tests are all ``Ada``."""
        return ReviewItem(
            id=self.review_id,
            kind=self.kind,
            content_id=self.content_id,
            version=self.version,
            text=self.text,
            category=self.category,
            author_id=self.author_id,
            author_name="Ada",
            flagged_at=self.flagged_at,
            is_edit=self.target == "revision",
            image_path=self.image_path,
        )

    @property
    def cursor(self) -> ReviewCursor:
        return ReviewCursor(flagged_at=self.flagged_at, id=self.review_id)

    def resolved(self, decision: ReviewDecision) -> ResolvedReview:
        status = (
            ModerationStatus.APPROVED
            if decision is ReviewDecision.APPROVE
            else ModerationStatus.REJECTED
        )
        return ResolvedReview(
            ref=ModeratedRef(
                kind=self.kind, content_id=self.content_id, version=self.version
            ),
            status=status,
        )


async def waiting(
    context: Env, target: str, *, image_path: str | None = None
) -> uuid.UUID:
    """A content (or revision) waiting for the verdict of the worker."""
    if target == "post":
        return (await _post(context, image_path=image_path)).id
    if target == "revision":
        return (await _with_revision(context)).id
    return await _message(context, KIND[target], PENDING)


async def flag(
    context: Env,
    target: str,
    content_id: uuid.UUID,
    *,
    at: datetime = FLAGGED_AT,
    category: str | None = CATEGORY,
    version: int | None = None,
    image_path: str | None = None,
) -> InReview:
    """The worker flags the waiting version."""
    kind = KIND[target]
    version = version or (2 if target == "revision" else 1)
    await context.content().apply(
        _item(kind, content_id, version), FLAGGED, now=at, category=category
    )
    async with context.engine.connect() as connection:
        review_id = await connection.scalar(
            REVIEW_ID, {"id": content_id, "version": version}
        )
        author_id, content_text = (
            await connection.execute(AUTHOR_AND_TEXT[target], {"id": content_id})
        ).one()
    assert review_id is not None
    return InReview(
        target=target,
        kind=kind,
        content_id=content_id,
        version=version,
        review_id=review_id,
        author_id=author_id,
        text=content_text,
        flagged_at=at,
        category=category,
        image_path=image_path if target == "post" else None,
    )


async def in_review(
    context: Env,
    target: str,
    *,
    at: datetime = FLAGGED_AT,
    category: str | None = CATEGORY,
    image_path: str | None = None,
) -> InReview:
    """A content in review; the outbox entry of a direct message is already closed,
    as the dispatcher leaves it."""
    content_id = await waiting(context, target, image_path=image_path)
    flagged = await flag(
        context,
        target,
        content_id,
        at=at,
        category=category,
        image_path=image_path,
    )
    if target == "direct_message":
        await context.execute(CLOSE_OUTBOX, at=CLOSED_AT, origin=ORIGIN, id=content_id)
    return flagged


async def _row(context: Env, statement: Any, key: object) -> dict[str, Any] | None:
    async with context.engine.connect() as connection:
        row = (await connection.execute(statement, {"id": key})).one_or_none()
    return None if row is None else dict(row._mapping)


async def state(context: Env, flagged: InReview) -> dict[str, dict[str, Any] | None]:
    """Everything a resolution may write: the content, the review and the outbox."""
    return {
        "content": await _row(context, CONTENT_ROW[flagged.kind], flagged.content_id),
        "review": await _row(context, REVIEW_ROW, flagged.review_id),
        "outbox": await _row(context, OUTBOX_ROW, flagged.content_id),
    }


# --- obsolete reviews: what the queue hides and a decision rejects -------------

DECIDE = text(
    "UPDATE moderation_review SET decision = 'reject', resolved_at = now()"
    " WHERE id = :id"
)
OTHER_REVIEW_VERSION = text("UPDATE moderation_review SET version = 2 WHERE id = :id")
NEWER_POST_VERSION = text("UPDATE posts SET version = version + 1 WHERE id = :id")
SET_STATUS = {
    ("post", "approved"): text(
        "UPDATE posts SET moderation_status = 'approved' WHERE id = :id"
    ),
    ("post", "rejected"): text(
        "UPDATE posts SET moderation_status = 'rejected' WHERE id = :id"
    ),
    ("post", "pending"): text(
        "UPDATE posts SET moderation_status = 'pending' WHERE id = :id"
    ),
    ("revision", "revision_rejected"): text(
        "UPDATE posts SET pending_revision_status = 'rejected' WHERE id = :id"
    ),
    ("revision", "revision_pending"): text(
        "UPDATE posts SET pending_revision_status = 'pending' WHERE id = :id"
    ),
    ("revision", "revision_dropped"): text(
        "UPDATE posts SET pending_revision_text = NULL,"
        " pending_revision_status = NULL WHERE id = :id"
    ),
    ("chat_message", "approved"): text(
        "UPDATE chat_messages SET moderation_status = 'approved' WHERE id = :id"
    ),
    ("chat_message", "rejected"): text(
        "UPDATE chat_messages SET moderation_status = 'rejected' WHERE id = :id"
    ),
    ("chat_message", "pending"): text(
        "UPDATE chat_messages SET moderation_status = 'pending' WHERE id = :id"
    ),
    ("direct_message", "approved"): text(
        "UPDATE direct_messages SET moderation_status = 'approved' WHERE id = :id"
    ),
    ("direct_message", "rejected"): text(
        "UPDATE direct_messages SET moderation_status = 'rejected' WHERE id = :id"
    ),
    ("direct_message", "pending"): text(
        "UPDATE direct_messages SET moderation_status = 'pending' WHERE id = :id"
    ),
}
OBSOLETE = [
    (target, change)
    for target in TARGETS
    for change in ("other_version", "deleted", "resolved")
] + list(SET_STATUS)


async def make_obsolete(context: Env, flagged: InReview, change: str) -> None:
    if change == "resolved":
        await context.execute(DECIDE, id=flagged.review_id)
    elif change == "deleted":
        await context.execute(DELETE_CONTENT[flagged.kind], id=flagged.content_id)
    elif change != "other_version":
        await context.execute(
            SET_STATUS[(flagged.target, change)], id=flagged.content_id
        )
    elif flagged.kind is POST:
        # Still in review, but it is a newer version than the one of the review.
        await context.execute(NEWER_POST_VERSION, id=flagged.content_id)
    else:
        # A message has no versions: the review is the one of another version.
        await context.execute(OTHER_REVIEW_VERSION, id=flagged.review_id)
