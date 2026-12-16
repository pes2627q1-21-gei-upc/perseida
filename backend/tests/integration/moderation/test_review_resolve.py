"""A moderator decides: ``SqlModerationReviews.resolve`` (TG-812, task 2/5, criteria 3,
6 and 7).

The content and the review are written in one transaction, with both rows locked;
an obsolete or unknown review changes nothing; an approved direct message goes back
to the outbox, which the real dispatcher delivers with its usual checks. Real
PostgreSQL.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    async_sessionmaker,
    create_async_engine,
)

from app.domain.direct_chat.models import UserBlock
from app.domain.moderation.errors import MODERATION_REVIEW_NOT_FOUND
from app.domain.moderation.models import ResolvedReview
from app.domain.shared.errors import ConflictError, NotFoundError
from app.domain.shared.moderation import MODERATION_REVIEW_CONFLICT, ReviewDecision
from app.infrastructure.direct_chat.outbox import DirectOutboxDispatcher
from app.infrastructure.direct_chat.repository import SqlUserBlockRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.main import build_moderation_reviews
from tests.fakes.direct_chat import FakeDirectMessageBroadcaster
from tests.integration.moderation.review_support import (  # noqa: F401
    CLOSED_AT,
    OBSOLETE,
    ORIGIN,
    RESOLVED_AT,
    START,
    TARGETS,
    InReview,
    ctx,
    flag,
    in_review,
    make_obsolete,
    reviews_of,
    state,
    waiting,
)
from tests.integration.moderation.test_moderated_content import (  # noqa: F401
    DELETE_CONTENT,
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

APPROVE = ReviewDecision.APPROVE
REJECT = ReviewDecision.REJECT
DECISIONS = (APPROVE, REJECT)

SET_ORIGIN = text(
    "UPDATE direct_message_outbox SET origin = :origin WHERE message_id = :id"
)
OTHER_USER_OF_THE_MESSAGE = text(
    "SELECT CASE WHEN c.user_a_id = m.sender_id THEN c.user_b_id ELSE c.user_a_id"
    " END FROM direct_messages m JOIN direct_conversations c"
    " ON c.id = m.conversation_id WHERE m.id = :id"
)
HIDE = {
    "post": text("UPDATE posts SET hidden_at = now() WHERE id = :id"),
    "revision": text("UPDATE posts SET hidden_at = now() WHERE id = :id"),
    "chat_message": text("UPDATE chat_messages SET hidden_at = now() WHERE id = :id"),
    "direct_message": text(
        "UPDATE direct_messages SET hidden_at = now() WHERE id = :id"
    ),
}


async def _resolve(
    context: Env,
    flagged: InReview,
    decision: ReviewDecision,
    moderator_id: uuid.UUID | None = None,
) -> ResolvedReview:
    if moderator_id is None:
        moderator_id = (await _user(context)).id
    return await reviews_of(context).resolve(
        flagged.review_id, decision, moderator_id=moderator_id, now=RESOLVED_AT
    )


def _content_after(
    target: str, decision: ReviewDecision, before: dict[str, Any]
) -> dict[str, Any]:
    """The content row once decided; every other column stays as it was."""
    status = "approved" if decision is APPROVE else "rejected"
    if target != "revision":
        return before | {"moderation_status": status}
    if decision is REJECT:
        # The approved text stays published.
        return before | {"pending_revision_status": "rejected"}
    return before | {
        "text": before["pending_revision_text"],
        "edited_at": RESOLVED_AT,
        "pending_revision_text": None,
        "pending_revision_status": None,
    }


# --- the decision ------------------------------------------------------------


@pytest.mark.parametrize("decision", DECISIONS, ids=str)
@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c3_c7_resolve_writes_the_content_and_who_decided_when(
    target: str,
    decision: ReviewDecision,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, target)
    moderator = await _user(ctx)
    before = await state(ctx, flagged)

    resolved = await _resolve(ctx, flagged, decision, moderator.id)

    assert resolved == flagged.resolved(decision)
    after = await state(ctx, flagged)
    assert before["content"] is not None and before["review"] is not None
    assert after["content"] == _content_after(target, decision, before["content"])
    assert after["review"] == before["review"] | {
        "decision": decision.value,
        "resolved_by": moderator.id,
        "resolved_at": RESOLVED_AT,
    }
    assert (await reviews_of(ctx).page(None, START, 20)).items == []


@pytest.mark.parametrize("decision", DECISIONS, ids=str)
@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c3_resolve_decides_content_hidden_by_reports_and_keeps_it_hidden(
    target: str,
    decision: ReviewDecision,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, target)
    await ctx.execute(HIDE[target], id=flagged.content_id)
    before = await state(ctx, flagged)

    await _resolve(ctx, flagged, decision)

    after = await state(ctx, flagged)
    assert before["content"] is not None
    assert before["content"]["hidden_at"] is not None
    assert after["content"] == _content_after(target, decision, before["content"])


async def test_tg812_c3_a_moderator_may_decide_her_own_content(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "post")

    resolved = await _resolve(ctx, flagged, APPROVE, flagged.author_id)

    assert resolved == flagged.resolved(APPROVE)
    review = (await state(ctx, flagged))["review"]
    assert review is not None and review["resolved_by"] == flagged.author_id


async def test_tg812_c3_resolve_touches_no_other_review(ctx: Env) -> None:  # noqa: F811
    others = [await in_review(ctx, target) for target in TARGETS]
    flagged = [await in_review(ctx, target) for target in TARGETS]
    before = [await state(ctx, other) for other in others]

    for decided in flagged:
        await _resolve(ctx, decided, APPROVE)

    assert [await state(ctx, other) for other in others] == before


# --- conflicts and unknown reviews -------------------------------------------


@pytest.mark.parametrize("decision", DECISIONS, ids=str)
@pytest.mark.parametrize(("target", "change"), OBSOLETE)
async def test_tg812_c6_resolve_of_an_obsolete_review_conflicts_without_changes(
    target: str,
    change: str,
    decision: ReviewDecision,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, target)
    await make_obsolete(ctx, flagged, change)
    before = await state(ctx, flagged)

    with pytest.raises(ConflictError) as error:
        await _resolve(ctx, flagged, decision)

    assert error.value.code == MODERATION_REVIEW_CONFLICT
    assert await state(ctx, flagged) == before


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c6_resolving_a_second_time_conflicts_and_keeps_the_first(
    target: str,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, target)
    await _resolve(ctx, flagged, REJECT)
    before = await state(ctx, flagged)

    with pytest.raises(ConflictError) as error:
        await _resolve(ctx, flagged, APPROVE)

    assert error.value.code == MODERATION_REVIEW_CONFLICT
    assert await state(ctx, flagged) == before


async def test_tg812_c6_the_review_of_an_edited_post_conflicts(
    ctx: Env,  # noqa: F811
) -> None:
    # The author edits a post in review and the new version is flagged too.
    old = await in_review(ctx, "post")
    post = await ctx.posts.get_by_id(old.content_id)
    assert post is not None
    edited = post.submit_edit("Text editat mentre esperava la revisió")
    await ctx.posts.update(edited, expected_version=post.version)
    current = await flag(ctx, "post", old.content_id, version=2)
    before = [await state(ctx, old), await state(ctx, current)]

    with pytest.raises(ConflictError) as error:
        await _resolve(ctx, old, APPROVE)

    assert error.value.code == MODERATION_REVIEW_CONFLICT
    assert [await state(ctx, old), await state(ctx, current)] == before


async def test_tg812_c6_resolve_of_an_unknown_review_is_not_found(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "direct_message")
    moderator = await _user(ctx)
    before = await state(ctx, flagged)

    with pytest.raises(NotFoundError) as error:
        await reviews_of(ctx).resolve(
            2**62, APPROVE, moderator_id=moderator.id, now=RESOLVED_AT
        )

    assert error.value.code == MODERATION_REVIEW_NOT_FOUND
    assert await state(ctx, flagged) == before


# --- one transaction ---------------------------------------------------------

REFUSING_FUNCTION = text(
    "CREATE OR REPLACE FUNCTION tg812_refuse() RETURNS trigger LANGUAGE plpgsql"
    " AS $$ BEGIN RAISE EXCEPTION 'write refused by the test'; END $$"
)
DROP_REFUSING_FUNCTION = text("DROP FUNCTION tg812_refuse() CASCADE")
REFUSE_UPDATES = {
    "posts": text(
        "CREATE TRIGGER tg812_refuse BEFORE UPDATE ON posts"
        " FOR EACH ROW EXECUTE FUNCTION tg812_refuse()"
    ),
    "chat_messages": text(
        "CREATE TRIGGER tg812_refuse BEFORE UPDATE ON chat_messages"
        " FOR EACH ROW EXECUTE FUNCTION tg812_refuse()"
    ),
    "direct_messages": text(
        "CREATE TRIGGER tg812_refuse BEFORE UPDATE ON direct_messages"
        " FOR EACH ROW EXECUTE FUNCTION tg812_refuse()"
    ),
    "direct_message_outbox": text(
        "CREATE TRIGGER tg812_refuse BEFORE UPDATE ON direct_message_outbox"
        " FOR EACH ROW EXECUTE FUNCTION tg812_refuse()"
    ),
    "moderation_review": text(
        "CREATE TRIGGER tg812_refuse BEFORE UPDATE ON moderation_review"
        " FOR EACH ROW EXECUTE FUNCTION tg812_refuse()"
    ),
}


@asynccontextmanager
async def _updates_refused(context: Env, table: str) -> AsyncIterator[None]:
    async with context.engine.begin() as connection:
        await connection.execute(REFUSING_FUNCTION)
        await connection.execute(REFUSE_UPDATES[table])
    try:
        yield
    finally:
        # The trigger goes with its function.
        await context.execute(DROP_REFUSING_FUNCTION)


@pytest.mark.parametrize(
    ("target", "table"),
    [
        ("post", "posts"),
        ("revision", "posts"),
        ("chat_message", "chat_messages"),
        ("direct_message", "direct_messages"),
        ("direct_message", "direct_message_outbox"),
        *((target, "moderation_review") for target in TARGETS),
    ],
)
async def test_tg812_c7_a_refused_write_leaves_nothing_written(
    target: str,
    table: str,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, target)
    moderator = await _user(ctx)
    before = await state(ctx, flagged)

    async with _updates_refused(ctx, table):
        with pytest.raises(DBAPIError):
            await _resolve(ctx, flagged, APPROVE, moderator.id)

    assert await state(ctx, flagged) == before


# --- concurrency -------------------------------------------------------------
# A transaction of the test holds a row; the resolution is started and observed in
# PostgreSQL until it waits for that lock. Only then the test commits.

BLOCKED = text(
    "SELECT count(*) FROM pg_stat_activity"
    " WHERE application_name = :name AND wait_event_type = 'Lock'"
)
LOCK_REVIEW = text("SELECT id FROM moderation_review WHERE id = :id FOR UPDATE")
DECIDED_MEANWHILE = text(
    "UPDATE moderation_review SET decision = 'reject', resolved_at = now()"
    " WHERE id = :id"
)
CHANGED_MEANWHILE = {
    "post": text(
        "UPDATE posts SET version = version + 1, moderation_status = 'pending',"
        " text = 'Text editat alhora' WHERE id = :id"
    ),
    "revision": text(
        "UPDATE posts SET version = version + 1, pending_revision_status = 'pending',"
        " pending_revision_text = 'Text editat alhora' WHERE id = :id"
    ),
    "chat_message": text(
        "UPDATE chat_messages SET moderation_status = 'rejected' WHERE id = :id"
    ),
    "direct_message": text(
        "UPDATE direct_messages SET moderation_status = 'rejected' WHERE id = :id"
    ),
}
CLOSED_MEANWHILE = text(
    "UPDATE direct_message_outbox SET delivered_at = :at WHERE message_id = :id"
)
OPEN_OUTBOX = text(
    "UPDATE direct_message_outbox SET delivered_at = NULL, attempts = 0"
    " WHERE message_id = :id"
)

type Resolution = asyncio.Task[ResolvedReview]


async def _wait_until_blocked(context: Env, name: str, tasks: list[Resolution]) -> None:
    """Until every task waits for a lock, or one ends without having waited."""
    async with asyncio.timeout(5):
        while not any(task.done() for task in tasks):
            async with context.engine.connect() as connection:
                if await connection.scalar(BLOCKED, {"name": name}) >= len(tasks):
                    return
            await asyncio.sleep(0.01)


async def _while_held(
    context: Env,
    hold: Callable[[AsyncConnection], Awaitable[object]],
    calls: list[tuple[InReview, ReviewDecision, uuid.UUID]],
) -> list[ResolvedReview | BaseException]:
    """Run the resolutions while a transaction of the test holds what ``hold`` took,
    commit it once they all wait, and give their results."""
    name = f"tg812-{uuid.uuid4().hex}"
    engine = create_async_engine(
        DatabaseSettings().database_url,
        connect_args={"server_settings": {"application_name": name}},
    )
    reviews = build_moderation_reviews(async_sessionmaker(engine))
    tasks: list[Resolution] = []
    try:
        async with context.engine.connect() as holder:
            transaction = await holder.begin()
            await hold(holder)
            tasks = [
                asyncio.create_task(
                    reviews.resolve(
                        flagged.review_id,
                        decision,
                        moderator_id=moderator_id,
                        now=RESOLVED_AT,
                    )
                )
                for flagged, decision, moderator_id in calls
            ]
            await _wait_until_blocked(context, name, tasks)
            assert [task.done() for task in tasks] == [False] * len(tasks)
            await transaction.commit()
        async with asyncio.timeout(5):
            return await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await engine.dispose()


def _assert_conflict(outcome: object) -> None:
    assert isinstance(outcome, ConflictError), outcome
    assert outcome.code == MODERATION_REVIEW_CONFLICT


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c6_of_two_concurrent_resolutions_one_wins(
    target: str,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, target)
    first, second = await _user(ctx), await _user(ctx)
    calls = [(flagged, APPROVE, first.id), (flagged, REJECT, second.id)]
    before = await state(ctx, flagged)

    outcomes = await _while_held(
        ctx,
        lambda holder: holder.execute(LOCK_REVIEW, {"id": flagged.review_id}),
        calls,
    )

    winners = [
        call
        for call, outcome in zip(calls, outcomes, strict=True)
        if isinstance(outcome, ResolvedReview)
    ]
    assert len(winners) == 1, outcomes
    _, decision, moderator_id = winners[0]
    assert flagged.resolved(decision) in outcomes
    for outcome in outcomes:
        if not isinstance(outcome, ResolvedReview):
            _assert_conflict(outcome)
    after = await state(ctx, flagged)
    assert before["content"] is not None and after["review"] is not None
    assert after["content"] == _content_after(target, decision, before["content"])
    assert after["review"]["decision"] == decision.value
    assert after["review"]["resolved_by"] == moderator_id


@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c6_resolve_waits_for_the_review_being_decided(
    target: str,
    ctx: Env,  # noqa: F811
) -> None:
    # FOR UPDATE on the review: the content is still in review, only the row says no.
    flagged = await in_review(ctx, target)
    moderator = await _user(ctx)
    before = await state(ctx, flagged)

    [outcome] = await _while_held(
        ctx,
        lambda holder: holder.execute(DECIDED_MEANWHILE, {"id": flagged.review_id}),
        [(flagged, APPROVE, moderator.id)],
    )

    _assert_conflict(outcome)
    after = await state(ctx, flagged)
    assert after["content"] == before["content"]
    assert after["outbox"] == before["outbox"]
    assert after["review"] is not None
    assert after["review"]["decision"] == "reject"
    assert after["review"]["resolved_by"] is None


def _changed_meanwhile(target: str, before: dict[str, Any]) -> dict[str, Any]:
    """The content row once ``CHANGED_MEANWHILE`` is committed, and nothing else."""
    if target == "post":
        return before | {
            "version": before["version"] + 1,
            "moderation_status": "pending",
            "text": "Text editat alhora",
        }
    if target == "revision":
        return before | {
            "version": before["version"] + 1,
            "pending_revision_status": "pending",
            "pending_revision_text": "Text editat alhora",
        }
    return before | {"moderation_status": "rejected"}


@pytest.mark.parametrize("change", ["changed", "deleted"])
@pytest.mark.parametrize("target", TARGETS)
async def test_tg812_c6_resolve_waits_for_the_content_being_written(
    target: str,
    change: str,
    ctx: Env,  # noqa: F811
) -> None:
    # FOR UPDATE on the content: an edit or a deletion in course is never undone.
    flagged = await in_review(ctx, target)
    moderator = await _user(ctx)
    statement = (
        CHANGED_MEANWHILE[target]
        if change == "changed"
        else DELETE_CONTENT[flagged.kind]
    )
    before = await state(ctx, flagged)

    [outcome] = await _while_held(
        ctx,
        lambda holder: holder.execute(statement, {"id": flagged.content_id}),
        [(flagged, APPROVE, moderator.id)],
    )

    _assert_conflict(outcome)
    after = await state(ctx, flagged)
    assert after["review"] == before["review"]
    assert before["content"] is not None
    if change == "deleted":
        assert after["content"] is None
    else:
        assert after["content"] == _changed_meanwhile(target, before["content"])
        assert after["outbox"] == before["outbox"]


# --- the direct message goes back to the outbox ------------------------------


async def _recipient(context: Env, flagged: InReview) -> uuid.UUID:
    async with context.engine.connect() as connection:
        found = await connection.scalar(
            OTHER_USER_OF_THE_MESSAGE, {"id": flagged.content_id}
        )
    assert isinstance(found, uuid.UUID)
    return found


async def _dispatch(context: Env, message_id: uuid.UUID) -> list[tuple[Any, ...]]:
    """A pass of the real dispatcher; what it delivered of that message."""
    broadcaster = FakeDirectMessageBroadcaster()
    await DirectOutboxDispatcher(context.sessions, broadcaster).dispatch_once()
    return [
        (message.id, message.text, recipient, origin)
        for message, recipient, origin in broadcaster.calls
        if message.id == message_id
    ]


async def test_tg812_c3_approving_a_direct_message_reopens_its_outbox_entry(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "direct_message")
    before = await state(ctx, flagged)
    assert before["outbox"] is not None
    assert before["outbox"]["delivered_at"] == CLOSED_AT
    assert before["outbox"]["attempts"] == 3

    await _resolve(ctx, flagged, APPROVE)

    assert (await state(ctx, flagged))["outbox"] == before["outbox"] | {
        "delivered_at": None,
        "attempts": 0,
    }


async def test_tg812_c3_rejecting_a_direct_message_keeps_its_outbox_entry_closed(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "direct_message")
    before = await state(ctx, flagged)

    await _resolve(ctx, flagged, REJECT)

    assert (await state(ctx, flagged))["outbox"] == before["outbox"]
    assert await _dispatch(ctx, flagged.content_id) == []


async def test_tg812_c3_the_dispatcher_delivers_an_approved_direct_message(
    ctx: Env,  # noqa: F811
) -> None:
    content_id = await waiting(ctx, "direct_message")
    flagged = await flag(ctx, "direct_message", content_id)
    await ctx.execute(SET_ORIGIN, origin=ORIGIN, id=content_id)
    # While in review the dispatcher closes the entry without delivering it.
    assert await _dispatch(ctx, content_id) == []
    closed = (await state(ctx, flagged))["outbox"]
    assert closed is not None and closed["delivered_at"] is not None

    await _resolve(ctx, flagged, APPROVE)

    recipient = await _recipient(ctx, flagged)
    assert await _dispatch(ctx, content_id) == [
        (content_id, flagged.text, recipient, ORIGIN)
    ]
    # Once only.
    assert await _dispatch(ctx, content_id) == []


@pytest.mark.parametrize("blocker", ["recipient", "sender"])
async def test_tg812_c3_an_approved_direct_message_is_not_delivered_with_a_block(
    blocker: str,
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "direct_message")
    recipient = await _recipient(ctx, flagged)
    pair = (recipient, flagged.author_id)
    await SqlUserBlockRepository(ctx.sessions).block(
        UserBlock.create(*(pair if blocker == "recipient" else pair[::-1]))
    )

    await _resolve(ctx, flagged, APPROVE)

    assert await _dispatch(ctx, flagged.content_id) == []
    after = await state(ctx, flagged)
    assert after["content"] is not None and after["outbox"] is not None
    assert after["content"]["moderation_status"] == "approved"
    assert after["outbox"]["delivered_at"] is not None


async def test_tg812_c3_an_approved_hidden_direct_message_is_not_delivered(
    ctx: Env,  # noqa: F811
) -> None:
    flagged = await in_review(ctx, "direct_message")
    await ctx.execute(HIDE["direct_message"], id=flagged.content_id)

    await _resolve(ctx, flagged, APPROVE)

    assert await _dispatch(ctx, flagged.content_id) == []


async def test_tg812_c3_an_entry_being_closed_by_the_dispatcher_ends_up_open(
    ctx: Env,  # noqa: F811
) -> None:
    # The dispatcher read the message in review and has not committed its closing.
    flagged = await in_review(ctx, "direct_message")
    await ctx.execute(OPEN_OUTBOX, id=flagged.content_id)
    moderator = await _user(ctx)

    [outcome] = await _while_held(
        ctx,
        lambda holder: holder.execute(
            CLOSED_MEANWHILE, {"at": CLOSED_AT, "id": flagged.content_id}
        ),
        [(flagged, APPROVE, moderator.id)],
    )

    assert outcome == flagged.resolved(APPROVE)
    outbox = (await state(ctx, flagged))["outbox"]
    assert outbox is not None and outbox["delivered_at"] is None
