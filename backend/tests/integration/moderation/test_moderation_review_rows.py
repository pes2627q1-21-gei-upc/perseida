"""SqlModeratedContent leaves what it sends to review for a moderator (TG-812, cycle C).

When ``apply`` leaves a version ``in_review`` (a flagged post, chat message, direct
message or revision of a post), it writes in the same transaction one row of
``moderation_review`` with the category of the evaluator and the time of the worker.
An allowed verdict, a version that is no longer the current one and a content
already resolved or deleted write nothing; applying twice leaves one row.

Real PostgreSQL. The fixture of ``test_moderated_content`` creates the content and
removes it; this module also removes the review rows of that content (no FK).
"""

import os
import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from sqlalchemy import text

from app.domain.moderation.models import ContentKind
from app.domain.posts.models import PostRevision
from tests.integration.moderation.test_moderated_content import (  # noqa: F401
    ALLOW,
    APPLIED_AT,
    APPROVED,
    CHAT,
    DELETE_CONTENT,
    DIRECT,
    FLAGGED,
    IN_REVIEW,
    PENDING,
    POST,
    PREFIX,
    REVISION_TEXT,
    Env,
    _item,
    _message,
    _post,
    _with_revision,
    env,
)
from tests.integration.test_post_repository import (  # noqa: F401
    _migrated,
    _preexisting_data_is_kept,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

CATEGORY = "categoria-sintetica"
# What can be sent to review: the three kinds of content and the edit of a post.
TARGETS = ("post", "chat_message", "direct_message", "revision")

REVIEW_TABLE_EXISTS = text("SELECT to_regclass('moderation_review') IS NOT NULL")
DELETE_OWN_REVIEWS = text(
    "DELETE FROM moderation_review WHERE content_id IN ("
    " SELECT p.id FROM posts p JOIN users u ON u.id = p.user_id"
    "  WHERE u.email LIKE :prefix"
    " UNION SELECT m.id FROM chat_messages m JOIN users u ON u.id = m.author_id"
    "  WHERE u.email LIKE :prefix"
    " UNION SELECT d.id FROM direct_messages d JOIN users u ON u.id = d.sender_id"
    "  WHERE u.email LIKE :prefix)"
)
REVIEWS_OF = text(
    "SELECT content_type, content_id, version, category, flagged_at, decision,"
    " resolved_by, resolved_at FROM moderation_review WHERE content_id = :id"
    " ORDER BY id"
)
SEED_REVIEW = text(
    "INSERT INTO moderation_review (content_type, content_id, version, category,"
    " flagged_at) VALUES (:content_type, :content_id, :version, :category,"
    " :flagged_at)"
)
STATUS_OF = {
    POST: text("SELECT moderation_status FROM posts WHERE id = :id"),
    CHAT: text("SELECT moderation_status FROM chat_messages WHERE id = :id"),
    DIRECT: text("SELECT moderation_status FROM direct_messages WHERE id = :id"),
}
REVISION_STATUS = text("SELECT pending_revision_status FROM posts WHERE id = :id")


@pytest.fixture
async def reviews(env: Env) -> AsyncIterator[Env]:  # noqa: F811
    """``env``, removing on exit the review rows of its content."""
    try:
        yield env
    finally:
        async with env.engine.begin() as connection:
            if await connection.scalar(REVIEW_TABLE_EXISTS):
                await connection.execute(DELETE_OWN_REVIEWS, {"prefix": f"{PREFIX}-%"})


async def _waiting(ctx: Env, target: str) -> tuple[ContentKind, uuid.UUID, int]:
    """A content (or revision) waiting for the verdict of the worker."""
    if target == "post":
        return POST, (await _post(ctx)).id, 1
    if target == "revision":
        return POST, (await _with_revision(ctx)).id, 2
    kind = ContentKind(target)
    return kind, await _message(ctx, kind, PENDING), 1


async def _already_in_review(
    ctx: Env, target: str
) -> tuple[ContentKind, uuid.UUID, int]:
    """A content (or revision) already sent to review, without its review row."""
    if target == "post":
        return POST, (await _post(ctx, moderation_status=IN_REVIEW)).id, 1
    if target == "revision":
        post = await _post(
            ctx,
            moderation_status=APPROVED,
            version=2,
            pending_revision=PostRevision(text=REVISION_TEXT, status=IN_REVIEW),
        )
        return POST, post.id, 2
    kind = ContentKind(target)
    return kind, await _message(ctx, kind, IN_REVIEW), 1


async def _reviews(ctx: Env, content_id: uuid.UUID) -> list[tuple[Any, ...]]:
    async with ctx.engine.connect() as connection:
        rows = await connection.execute(REVIEWS_OF, {"id": content_id})
    return [tuple(row) for row in rows]


async def _status(
    ctx: Env, target: str, kind: ContentKind, content_id: uuid.UUID
) -> str:
    statement = REVISION_STATUS if target == "revision" else STATUS_OF[kind]
    async with ctx.engine.connect() as connection:
        return str(await connection.scalar(statement, {"id": content_id}))


def _open_review(
    kind: ContentKind, content_id: uuid.UUID, version: int, category: str | None
) -> tuple[Any, ...]:
    """The row of a review nobody has decided yet."""
    return (kind.value, content_id, version, category, APPLIED_AT, None, None, None)


# --- what goes to review -----------------------------------------


@pytest.mark.parametrize("category", [CATEGORY, None], ids=["category", "no_category"])
@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c_apply_flagged_leaves_an_open_review_of_the_version(
    target: str, category: str | None, reviews: Env
) -> None:
    # TG-812: the category of the evaluator (None if it gave none) and the time
    # of the worker.
    kind, content_id, version = await _waiting(reviews, target)

    await reviews.content().apply(
        _item(kind, content_id, version), FLAGGED, now=APPLIED_AT, category=category
    )

    assert await _status(reviews, target, kind, content_id) == "in_review"
    assert await _reviews(reviews, content_id) == [
        _open_review(kind, content_id, version, category)
    ]


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c_apply_allow_leaves_no_review(target: str, reviews: Env) -> None:
    kind, content_id, version = await _waiting(reviews, target)

    await reviews.content().apply(
        _item(kind, content_id, version), ALLOW, now=APPLIED_AT
    )

    assert await _reviews(reviews, content_id) == []


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c_applying_flagged_twice_leaves_one_review(
    target: str, reviews: Env
) -> None:
    kind, content_id, version = await _waiting(reviews, target)
    content = reviews.content()
    item = _item(kind, content_id, version)

    await content.apply(item, FLAGGED, now=APPLIED_AT, category=CATEGORY)
    await content.apply(item, FLAGGED, now=APPLIED_AT, category="una-altra")

    assert await _reviews(reviews, content_id) == [
        _open_review(kind, content_id, version, CATEGORY)
    ]


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c_an_existing_review_of_the_version_is_kept(
    target: str, reviews: Env
) -> None:
    # ON CONFLICT DO NOTHING: the verdict is still applied, the row is not replaced.
    kind, content_id, version = await _waiting(reviews, target)
    await reviews.execute(
        SEED_REVIEW,
        content_type=kind.value,
        content_id=content_id,
        version=version,
        category=None,
        flagged_at=APPLIED_AT,
    )

    await reviews.content().apply(
        _item(kind, content_id, version), FLAGGED, now=APPLIED_AT, category=CATEGORY
    )

    assert await _status(reviews, target, kind, content_id) == "in_review"
    assert await _reviews(reviews, content_id) == [
        _open_review(kind, content_id, version, None)
    ]


# --- what does not go to review ----------------------------------


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c_apply_to_content_already_in_review_adds_no_review(
    target: str, reviews: Env
) -> None:
    # Already resolved by the worker: the verdict changes nothing, so no new row.
    kind, content_id, version = await _already_in_review(reviews, target)

    await reviews.content().apply(
        _item(kind, content_id, version), FLAGGED, now=APPLIED_AT, category=CATEGORY
    )

    assert await _reviews(reviews, content_id) == []


@pytest.mark.parametrize("revision", [False, True], ids=["new_post", "revision"])
async def test_tg812_c_a_flagged_version_edited_after_load_adds_no_review(
    revision: bool, reviews: Env
) -> None:
    post = await _with_revision(reviews) if revision else await _post(reviews)
    content = reviews.content()
    item = _item(POST, post.id, post.version)
    assert await content.load(item) is not None
    await reviews.posts.update(
        post.submit_edit("Text editat després"), expected_version=post.version
    )

    await content.apply(item, FLAGGED, now=APPLIED_AT, category=CATEGORY)

    assert await _reviews(reviews, post.id) == []


@pytest.mark.parametrize("target", ("post", "chat_message", "direct_message"))
async def test_tg812_c_a_flagged_deleted_content_adds_no_review(
    target: str, reviews: Env
) -> None:
    kind, content_id, version = await _waiting(reviews, target)
    await reviews.execute(DELETE_CONTENT[kind], id=content_id)

    await reviews.content().apply(
        _item(kind, content_id, version), FLAGGED, now=APPLIED_AT, category=CATEGORY
    )

    assert await _reviews(reviews, content_id) == []
