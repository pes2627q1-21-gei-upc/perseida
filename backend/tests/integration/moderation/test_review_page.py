"""The queue of reviews: ``SqlModerationReviews.page`` (TG-812, task 2/5, criterion 2).

Only the open reviews whose content still exists at that version and is still in
review, oldest first by ``(flagged_at, id)``, filtered by kind and paginated by
cursor. Real PostgreSQL.
"""

import os
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text

from app.domain.moderation.models import ContentKind, ReviewPage
from app.domain.posts.models import PostRevision
from app.domain.shared.moderation import ReviewDecision
from tests.integration.moderation.review_support import (  # noqa: F401
    CATEGORY,
    FLAGGED_AT,
    KIND,
    OBSOLETE,
    RESOLVED_AT,
    START,
    TARGETS,
    InReview,
    ctx,
    flag,
    in_review,
    make_obsolete,
    reviews_of,
    waiting,
)
from tests.integration.moderation.test_moderated_content import (  # noqa: F401
    CHAT,
    DIRECT,
    POST,
    Env,
    _user,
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

# More calls than pages any of these tests has: a cursor that never ends fails.
MAX_PAGES = 10
HIDE = {
    POST: text("UPDATE posts SET hidden_at = now() WHERE id = :id"),
    CHAT: text("UPDATE chat_messages SET hidden_at = now() WHERE id = :id"),
    DIRECT: text("UPDATE direct_messages SET hidden_at = now() WHERE id = :id"),
}
ANONYMOUS = text("UPDATE users SET display_name = NULL WHERE id = :id")


async def _mixed_queue(context: Env) -> list[InReview]:
    """Five reviews of every target, in the order the queue must give them.

    The newest is flagged first, and the three tied on ``flagged_at`` are flagged
    in the reverse order of the creation of their content: neither the order of
    arrival nor the content id gives the expected order.
    """
    newest = await in_review(context, "post", at=FLAGGED_AT + timedelta(hours=2))
    tied_at = FLAGGED_AT + timedelta(hours=1)
    targets = ("direct_message", "revision", "chat_message")
    created = [(target, await waiting(context, target)) for target in targets]
    tied = [
        await flag(context, target, content_id, at=tied_at)
        for target, content_id in reversed(created)
    ]
    oldest = await in_review(context, "post", at=FLAGGED_AT)
    return [oldest, *tied, newest]


# --- what an element carries -----------------------------------------------


@pytest.mark.parametrize("category", [CATEGORY, None], ids=["category", "no_category"])
@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c2_page_gives_every_field_of_a_review(
    target: str,
    category: str | None,
    ctx: Env,  # noqa: F811
) -> None:
    # TG-812 criterion 2: the text of the revision when it is an edit.
    flagged = await in_review(ctx, target, category=category)

    page = await reviews_of(ctx).page(None, START, 20)

    assert page == ReviewPage(items=[flagged.item], next_cursor=None)


async def test_tg812_c2_page_gives_no_name_for_an_author_without_one(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "chat_message")
    await ctx.execute(ANONYMOUS, id=flagged.author_id)

    page = await reviews_of(ctx).page(None, START, 20)

    assert page.items == [flagged.item.model_copy(update={"author_name": None})]


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c2_page_includes_content_hidden_by_reports_unmarked(
    target: str,
    ctx: Env,  # noqa: F811
) -> None:
    # TG-812 criterion 2 with TG-740: same element as if it were not hidden.
    flagged = await in_review(ctx, target)
    await ctx.execute(HIDE[flagged.kind], id=flagged.content_id)

    page = await reviews_of(ctx).page(None, START, 20)

    assert page.items == [flagged.item]


# --- order, filter and cursor ------------------------------------------------


async def test_tg812_c2_page_without_cursor_starts_at_the_oldest(
    ctx: Env,  # noqa: F811
) -> None:
    long_ago = datetime(1990, 1, 1, tzinfo=UTC)
    second = await in_review(ctx, "post", at=long_ago + timedelta(minutes=1))
    first = await in_review(ctx, "chat_message", at=long_ago)

    page = await reviews_of(ctx).page(None, None, 2)

    assert page.items == [first.item, second.item]


async def test_tg812_c2_page_orders_oldest_first_and_ties_by_review_id(
    ctx: Env,  # noqa: F811
) -> None:
    queue = await _mixed_queue(ctx)

    page = await reviews_of(ctx).page(None, START, 20)

    assert page == ReviewPage(
        items=[flagged.item for flagged in queue], next_cursor=None
    )


@pytest.mark.parametrize("limit", [1, 2, 3, 4, 5, 6])
async def test_tg812_c2_page_walks_the_queue_without_duplicates_nor_gaps(
    limit: int,
    ctx: Env,  # noqa: F811
) -> None:
    # Pages that cut a tie included; no cursor on the last page, also when full.
    queue = await _mixed_queue(ctx)
    expected = [
        ReviewPage(
            items=[flagged.item for flagged in queue[start : start + limit]],
            next_cursor=(
                queue[start + limit - 1].cursor if start + limit < len(queue) else None
            ),
        )
        for start in range(0, len(queue), limit)
    ]
    reviews = reviews_of(ctx)
    pages: list[ReviewPage] = []
    cursor = START

    for _ in range(MAX_PAGES):
        pages.append(await reviews.page(None, cursor, limit))
        if pages[-1].next_cursor is None:
            break
        cursor = pages[-1].next_cursor

    assert pages == expected


@pytest.mark.parametrize(
    "kind",
    (
        ContentKind.CHAT_MESSAGE,
        ContentKind.DIRECT_MESSAGE,
        ContentKind.POST,
        ContentKind.STORY,
    ),
    ids=str,
)
async def test_tg812_c2_page_filters_by_content_type_across_pages(
    kind: ContentKind,
    ctx: Env,  # noqa: F811
) -> None:
    # An edit of a post is of type post.
    queue = await _mixed_queue(ctx)
    expected = [flagged.item for flagged in queue if KIND[flagged.target] is kind]
    reviews = reviews_of(ctx)
    items = []
    cursor = START

    for _ in range(MAX_PAGES):
        page = await reviews.page(kind, cursor, 1)
        items.extend(page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert items == expected


async def test_tg812_c2_page_after_the_last_review_is_empty(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "post")

    page = await reviews_of(ctx).page(None, flagged.cursor, 20)

    assert page == ReviewPage(items=[], next_cursor=None)


async def test_tg812_c2_resolving_a_review_of_a_page_leaves_no_gap_in_the_next(
    ctx: Env,  # noqa: F811
) -> None:
    queue = await _mixed_queue(ctx)
    reviews = reviews_of(ctx)
    moderator = await _user(ctx)
    first = await reviews.page(None, START, 2)
    assert first.next_cursor == queue[1].cursor

    await reviews.resolve(
        queue[1].review_id,
        ReviewDecision.APPROVE,
        moderator_id=moderator.id,
        now=RESOLVED_AT,
    )
    second = await reviews.page(None, first.next_cursor, 2)

    assert second.items == [queue[2].item, queue[3].item]


# --- what the queue hides ----------------------------------------------------


@pytest.mark.parametrize(("target", "change"), OBSOLETE)
async def test_tg812_c2_page_excludes_an_obsolete_review(
    target: str,
    change: str,
    ctx: Env,  # noqa: F811
) -> None:
    # Older and newer than the obsolete one: it neither shows nor takes a place.
    older = await in_review(ctx, "chat_message", at=FLAGGED_AT - timedelta(hours=1))
    obsolete = await in_review(ctx, target)
    newer = await in_review(ctx, "post", at=FLAGGED_AT + timedelta(hours=1))
    await make_obsolete(ctx, obsolete, change)

    page = await reviews_of(ctx).page(None, START, 2)

    assert page == ReviewPage(items=[older.item, newer.item], next_cursor=None)


async def test_tg812_c2_page_shows_only_the_current_version_of_an_edited_post(
    ctx: Env,  # noqa: F811
) -> None:
    # The author edits a post in review and the new version is flagged too.
    first = await in_review(ctx, "post")
    post = await ctx.posts.get_by_id(first.content_id)
    assert post is not None and post.pending_revision is None
    edited = post.submit_edit("Text editat mentre esperava la revisió")
    await ctx.posts.update(edited, expected_version=post.version)
    current = await flag(ctx, "post", first.content_id, version=2)

    page = await reviews_of(ctx).page(None, START, 20)

    assert page.items == [current.item]
    assert current.item.text == "Text editat mentre esperava la revisió"
    assert current.item.is_edit is False


async def test_tg812_c2_page_shows_the_newest_text_of_a_re_edited_revision(
    ctx: Env,  # noqa: F811
) -> None:
    first = await in_review(ctx, "revision")
    post = await ctx.posts.get_by_id(first.content_id)
    assert post is not None
    assert isinstance(post.pending_revision, PostRevision)
    edited = post.submit_edit("Segona edició de la publicació")
    await ctx.posts.update(edited, expected_version=post.version)
    current = await flag(ctx, "revision", first.content_id, version=3)

    page = await reviews_of(ctx).page(None, START, 20)

    assert page.items == [current.item]
    assert current.item.text == "Segona edició de la publicació"
    assert current.item.is_edit is True


async def test_tg812_c2_page_includes_image_path_only_for_new_post_with_image(
    ctx: Env,  # noqa: F811
) -> None:
    post_with_image = await in_review(
        ctx, "post", at=FLAGGED_AT, image_path="posts/abc.jpg"
    )
    edit_with_image = await in_review(
        ctx, "revision", at=FLAGGED_AT + timedelta(minutes=1)
    )
    post_without_image = await in_review(
        ctx, "post", at=FLAGGED_AT + timedelta(minutes=2)
    )
    chat_message = await in_review(
        ctx, "chat_message", at=FLAGGED_AT + timedelta(minutes=3)
    )

    page = await reviews_of(ctx).page(None, START, 20)

    assert page.items == [
        post_with_image.item,
        edit_with_image.item,
        post_without_image.item,
        chat_message.item,
    ]
    assert page.items[0].image_path == "posts/abc.jpg"
    assert page.items[1].is_edit is True
    assert page.items[1].image_path is None
    assert page.items[2].image_path is None
    assert page.items[3].image_path is None
