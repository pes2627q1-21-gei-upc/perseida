"""The moderated content as the worker sees it: posts, chat and direct messages (4/8).

Criteria 4, 5, 7 and 14 of the US: ``load`` gives the worker the text (and the image of
a new post) of a version that still waits for a verdict, and ``apply`` writes the
verdict of that version only, in one transaction, without touching the queue. A
verdict of an obsolete version (the author edited in between) changes nothing.

Real PostgreSQL. The content is created through its repositories, which queue it in
the same transaction; the fixture removes the queued rows and its own users, events,
rooms, conversations and messages, so the database is left as it was found.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    async_sessionmaker,
    create_async_engine,
)

from app.domain.chat.models import ChatAuthor, ChatMessage, RoomTarget
from app.domain.direct_chat.models import DirectMessage
from app.domain.moderation.models import ContentKind, ModerationTarget, QueueItem
from app.domain.moderation.ports import ModeratedContent
from app.domain.posts.models import Post, PostAuthor, PostRevision
from app.domain.shared.errors import StaleWriteError
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.domain.users.models import User
from app.infrastructure.chat.repository import SqlChatRepository
from app.infrastructure.direct_chat.repository import (
    SqlDirectConversationRepository,
    SqlDirectMessageRepository,
)
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.repository import SqlPostRepository
from app.infrastructure.users.repository import SqlUserRepository
from app.main import build_moderated_content
from tests.factories.events import make_event
from tests.integration.moderation_queue_cleanup import (
    queued_rows_removed,
    reviewed_rows_removed,
)
from tests.integration.test_post_repository import (  # noqa: F401
    _migrated,
    _preexisting_data_is_kept,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

POST = ContentKind.POST
CHAT = ContentKind.CHAT_MESSAGE
DIRECT = ContentKind.DIRECT_MESSAGE
MESSAGES = (CHAT, DIRECT)
# The kinds these tests know how to create; the stories have their own module
# (tests/integration/test_story_moderation.py, TG-839).
KINDS = (POST, *MESSAGES)
PENDING = ModerationStatus.PENDING
APPROVED = ModerationStatus.APPROVED
IN_REVIEW = ModerationStatus.IN_REVIEW
ALLOW = Verdict.ALLOW
FLAGGED = Verdict.FLAGGED
NOW = datetime(2026, 12, 7, 21, 0, tzinfo=UTC)
# The time the worker passes to apply: an allowed revision is edited at it.
APPLIED_AT = datetime(2026, 12, 7, 21, 30, tzinfo=UTC)
PREFIX = "modcontent"
APPROVED_TEXT = "Text aprovat de la publicació"
REVISION_TEXT = "Text nou de la revisió"
IMAGE = "posts/0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.jpg"

# Explicit and in order: direct messages have RESTRICT keys; posts cascade.
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM chat_messages WHERE author_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM chat_rooms WHERE event_id IN"
        " (SELECT id FROM astronomical_events WHERE external_id LIKE :prefix)"
    ),
    text(
        "DELETE FROM direct_messages WHERE sender_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM direct_conversations WHERE user_a_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
        " OR user_b_id IN (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM posts WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE :prefix"),
)
STORED_POST = text(
    "SELECT moderation_status, version, text, edited_at, pending_revision_text,"
    " pending_revision_status, image_path, hidden_at FROM posts WHERE id = :id"
)
# Literal queries per table: table names never come from a variable.
STORED_MESSAGE = {
    CHAT: text("SELECT moderation_status, text FROM chat_messages WHERE id = :id"),
    DIRECT: text("SELECT moderation_status, text FROM direct_messages WHERE id = :id"),
}
HIDE = {
    POST: text("UPDATE posts SET hidden_at = now() WHERE id = :id"),
    CHAT: text("UPDATE chat_messages SET hidden_at = now() WHERE id = :id"),
    DIRECT: text("UPDATE direct_messages SET hidden_at = now() WHERE id = :id"),
}
DELETE_CONTENT = {
    POST: text("DELETE FROM posts WHERE id = :id"),
    CHAT: text("DELETE FROM chat_messages WHERE id = :id"),
    DIRECT: text("DELETE FROM direct_messages WHERE id = :id"),
}
QUEUED_FOR = text(
    "SELECT content_type, version FROM moderation_queue"
    " WHERE content_id = :id ORDER BY id"
)


class Env:
    """Engine, session factory and the adapter under test."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.sessions = async_sessionmaker(engine, expire_on_commit=False)
        self.posts = SqlPostRepository(self.sessions)

    def content(self) -> ModeratedContent:
        return build_moderated_content(self.sessions)

    async def execute(self, statement: Any, **params: object) -> None:
        async with self.engine.begin() as connection:
            await connection.execute(statement, params)

    async def post_row(self, post_id: uuid.UUID) -> dict[str, Any]:
        async with self.engine.connect() as connection:
            row = (await connection.execute(STORED_POST, {"id": post_id})).one()
        return dict(row._mapping)

    async def message_row(
        self, kind: ContentKind, message_id: uuid.UUID
    ) -> tuple[str, str] | None:
        async with self.engine.connect() as connection:
            row = (
                await connection.execute(STORED_MESSAGE[kind], {"id": message_id})
            ).one_or_none()
        return None if row is None else (str(row[0]), str(row[1]))

    async def queued(self, content_id: uuid.UUID) -> list[tuple[str, int]]:
        async with self.engine.connect() as connection:
            rows = await connection.execute(QUEUED_FOR, {"id": content_id})
        return [(row[0], row[1]) for row in rows]


@pytest.fixture
async def env(_migrated: None) -> AsyncIterator[Env]:  # noqa: F811
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        # The repositories queue what they save (TG-81) and apply sends content to
        # review (TG-812): those rows have no FK and go by hand.
        async with (
            queued_rows_removed(POST.value),
            queued_rows_removed(CHAT.value),
            queued_rows_removed(DIRECT.value),
            reviewed_rows_removed(),
        ):
            yield Env(engine)
    finally:
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%"})
        await engine.dispose()


# --- Data -------------------------------------------------------------------


async def _user(env: Env) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    return await SqlUserRepository(env.sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )


async def _event_id(env: Env) -> uuid.UUID:
    event = make_event(NOW + timedelta(days=1))
    async with env.sessions() as session:
        session.add(
            AstronomicalEventRow(
                id=event.id,
                source="catalog",
                external_id=f"{PREFIX}-{event.id}",
                title=event.title,
                summary=event.summary,
                category=event.category.value,
                starts_at=event.starts_at,
                ends_at=event.ends_at,
                latitude=None,
                longitude=None,
                source_url=event.source_url,
            )
        )
        await session.commit()
    return event.id


async def _post(env: Env, **changes: Any) -> Post:
    """A stored post, created through its repository (which queues it)."""
    user = await _user(env)
    post = Post.create(
        event_id=await _event_id(env),
        author=PostAuthor(id=user.id, name=user.display_name),
        text=APPROVED_TEXT,
        image_path=changes.pop("image_path", None),
    ).model_copy(update=changes)
    return await env.posts.create(post)


async def _with_revision(env: Env, status: ModerationStatus = PENDING) -> Post:
    """An approved post, with an image, whose edit waits as version 2."""
    return await _post(
        env,
        image_path=IMAGE,
        moderation_status=APPROVED,
        version=2,
        pending_revision=PostRevision(text=REVISION_TEXT, status=status),
    )


async def _chat_message(env: Env, status: ModerationStatus) -> uuid.UUID:
    author = await _user(env)
    repository = SqlChatRepository(env.sessions)
    room = await repository.get_or_create_room(RoomTarget.event(await _event_id(env)))
    message = ChatMessage(
        id=uuid.uuid7(),
        room_id=room.id,
        author=ChatAuthor(id=author.id, name=author.display_name),
        client_message_id=uuid.uuid4(),
        text=f"Missatge {status.value}",
        sent_at=NOW,
        moderation_status=status,
    )
    await repository.add_message(message)
    return message.id


async def _direct_message(env: Env, status: ModerationStatus) -> uuid.UUID:
    one, other = await _user(env), await _user(env)
    conversation, _ = await SqlDirectConversationRepository(env.sessions).get_or_create(
        one.id, other.id
    )
    message = DirectMessage(
        id=uuid.uuid7(),
        conversation_id=conversation.id,
        sender_id=one.id,
        text=f"Missatge {status.value}",
        sent_at=NOW,
        client_message_id=uuid.uuid4(),
        moderation_status=status,
    )
    await SqlDirectMessageRepository(env.sessions).add(message)
    return message.id


async def _message(env: Env, kind: ContentKind, status: ModerationStatus) -> uuid.UUID:
    if kind is CHAT:
        return await _chat_message(env, status)
    return await _direct_message(env, status)


def _item(kind: ContentKind, content_id: uuid.UUID, version: int = 1) -> QueueItem:
    # The adapter never looks at the id, the attempts or the time of the item.
    return QueueItem(
        id=1,
        kind=kind,
        content_id=content_id,
        version=version,
        attempts=0,
        next_attempt_at=NOW,
    )


# --- load: posts (criteris 4 i 7) -------------------------------------------


@pytest.mark.parametrize("image_path", [None, IMAGE])
async def test_tg81_c4_load_of_a_pending_post_gives_its_text_and_image(
    image_path: str | None, env: Env
) -> None:
    # TG-81 criteri 4
    post = await _post(env, image_path=image_path)

    target = await env.content().load(_item(POST, post.id))

    assert target == ModerationTarget(text=APPROVED_TEXT, image_path=image_path)


async def test_tg81_c4_load_of_a_pending_revision_gives_its_text_without_image(
    env: Env,
) -> None:
    # TG-81 criteri 4: the image was moderated with the first version (ADR-0044).
    post = await _with_revision(env)

    target = await env.content().load(_item(POST, post.id, 2))

    assert target == ModerationTarget(text=REVISION_TEXT, image_path=None)


@pytest.mark.parametrize(
    ("changes", "version"),
    [
        ({"moderation_status": IN_REVIEW}, 1),
        ({"moderation_status": APPROVED}, 1),
        (
            {
                "moderation_status": APPROVED,
                "version": 2,
                "pending_revision": PostRevision(text=REVISION_TEXT, status=IN_REVIEW),
            },
            2,
        ),
    ],
    ids=["in_review", "approved_without_revision", "revision_in_review"],
)
async def test_tg81_c7_load_of_a_post_that_no_longer_waits_is_none(
    changes: dict[str, Any], version: int, env: Env
) -> None:
    # TG-81 criteri 7: already resolved, so the worker drops the item.
    post = await _post(env, **changes)

    assert await env.content().load(_item(POST, post.id, version)) is None


@pytest.mark.parametrize("version", [1, 3])
async def test_tg81_c7_load_of_another_version_of_a_post_is_none(
    version: int, env: Env
) -> None:
    # TG-81 criteri 7: the waiting version is 2.
    post = await _with_revision(env)

    assert await env.content().load(_item(POST, post.id, version)) is None


async def test_tg81_c7_load_of_a_version_edited_after_it_was_queued_is_none(
    env: Env,
) -> None:
    # TG-81 criteri 7
    post = await _post(env)
    await env.posts.update(
        post.submit_edit("Text corregit"), expected_version=post.version
    )

    content = env.content()

    assert await content.load(_item(POST, post.id, 1)) is None
    assert await content.load(_item(POST, post.id, 2)) == ModerationTarget(
        text="Text corregit"
    )


# --- load: messages (criteris 4 i 7) ----------------------------------------


@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c4_load_of_a_pending_message_gives_its_text(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 4
    message_id = await _message(env, kind, PENDING)

    target = await env.content().load(_item(kind, message_id))

    assert target == ModerationTarget(text="Missatge pending", image_path=None)


@pytest.mark.parametrize("status", [APPROVED, IN_REVIEW])
@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c7_load_of_a_resolved_message_is_none(
    kind: ContentKind, status: ModerationStatus, env: Env
) -> None:
    # TG-81 criteri 7: already resolved, so the worker drops the item.
    message_id = await _message(env, kind, status)

    assert await env.content().load(_item(kind, message_id)) is None


@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c7_load_of_a_message_version_other_than_1_is_none(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 7: a message is never edited, its only version is 1.
    message_id = await _message(env, kind, PENDING)

    assert await env.content().load(_item(kind, message_id, 2)) is None


# --- load: deleted and hidden content (criteris 4 i 7) ----------------------


@pytest.mark.parametrize("kind", list(ContentKind))
async def test_tg81_c7_load_of_a_missing_content_is_none(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 7: an orphan item of the queue (the content was deleted).
    assert await env.content().load(_item(kind, uuid.uuid7())) is None


@pytest.mark.parametrize("kind", KINDS)
async def test_tg81_c4_hidden_content_is_still_loaded(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 4: hiding (TG-740) is independent of the moderation status.
    if kind is POST:
        content_id, expected = (await _post(env)).id, APPROVED_TEXT
    else:
        content_id, expected = await _message(env, kind, PENDING), "Missatge pending"
    await env.execute(HIDE[kind], id=content_id)

    target = await env.content().load(_item(kind, content_id))

    assert target is not None
    assert target.text == expected


# --- apply: posts (criteris 4, 5 i 7) ---------------------------------------


@pytest.mark.parametrize(
    ("verdict", "status"), [(ALLOW, APPROVED), (FLAGGED, IN_REVIEW)]
)
async def test_tg81_c4_c5_apply_resolves_a_pending_post(
    verdict: Verdict, status: ModerationStatus, env: Env
) -> None:
    # TG-81 criteris 4 i 5: allow -> approved, flagged -> in review.
    post = await _post(env, image_path=IMAGE)

    await env.content().apply(_item(POST, post.id), verdict, now=APPLIED_AT)

    stored = await env.post_row(post.id)
    assert stored["moderation_status"] == status.value
    assert (stored["version"], stored["text"], stored["image_path"]) == (
        1,
        APPROVED_TEXT,
        IMAGE,
    )
    assert stored["edited_at"] is None
    assert stored["pending_revision_text"] is None


async def test_tg81_c4_apply_allow_publishes_the_revision(env: Env) -> None:
    # TG-81 criteri 4: edited at the time of the worker, not at the clock of the DB.
    post = await _with_revision(env)

    await env.content().apply(_item(POST, post.id, 2), ALLOW, now=APPLIED_AT)

    stored = await env.post_row(post.id)
    assert stored["moderation_status"] == "approved"
    assert (stored["version"], stored["text"], stored["image_path"]) == (
        2,
        REVISION_TEXT,
        IMAGE,
    )
    assert stored["pending_revision_text"] is None
    assert stored["pending_revision_status"] is None
    assert stored["edited_at"] == APPLIED_AT


async def test_tg81_c5_apply_flagged_sends_the_revision_to_review(env: Env) -> None:
    # TG-81 criteri 5: the approved text keeps being shown.
    post = await _with_revision(env)

    await env.content().apply(_item(POST, post.id, 2), FLAGGED, now=APPLIED_AT)

    stored = await env.post_row(post.id)
    assert stored["moderation_status"] == "approved"
    assert (stored["version"], stored["text"], stored["edited_at"]) == (
        2,
        APPROVED_TEXT,
        None,
    )
    assert (stored["pending_revision_text"], stored["pending_revision_status"]) == (
        REVISION_TEXT,
        "in_review",
    )


@pytest.mark.parametrize("verdict", list(Verdict))
@pytest.mark.parametrize("revision", [False, True], ids=["new_post", "revision"])
async def test_tg81_c7_apply_of_a_version_edited_after_load_changes_nothing(
    revision: bool, verdict: Verdict, env: Env
) -> None:
    # TG-81 criteri 7: the author edits between load and apply of the same item.
    post = await _with_revision(env) if revision else await _post(env)
    content = env.content()
    item = _item(POST, post.id, post.version)
    assert await content.load(item) is not None
    await env.posts.update(
        post.submit_edit("Text editat després"), expected_version=post.version
    )
    edited = await env.post_row(post.id)
    assert edited["version"] == post.version + 1

    await content.apply(item, verdict, now=APPLIED_AT)

    assert await env.post_row(post.id) == edited


@pytest.mark.parametrize(
    ("changes", "version"),
    [
        ({"moderation_status": IN_REVIEW}, 1),
        (
            {
                "moderation_status": APPROVED,
                "version": 2,
                "pending_revision": PostRevision(text=REVISION_TEXT, status=IN_REVIEW),
            },
            2,
        ),
    ],
    ids=["in_review", "revision_in_review"],
)
async def test_tg81_c7_apply_to_a_post_already_resolved_changes_nothing(
    changes: dict[str, Any], version: int, env: Env
) -> None:
    # TG-81 criteri 7: only content waiting for a verdict is resolved.
    post = await _post(env, **changes)
    before = await env.post_row(post.id)

    await env.content().apply(_item(POST, post.id, version), ALLOW, now=APPLIED_AT)

    assert await env.post_row(post.id) == before


async def test_tg81_c4_apply_resolves_a_hidden_post_and_keeps_it_hidden(
    env: Env,
) -> None:
    # TG-81 criteri 4: hiding (TG-740) is independent of the moderation status.
    post = await _post(env)
    await env.execute(HIDE[POST], id=post.id)

    await env.content().apply(_item(POST, post.id), ALLOW, now=APPLIED_AT)

    stored = await env.post_row(post.id)
    assert stored["moderation_status"] == "approved"
    assert stored["hidden_at"] is not None


# --- apply: messages (criteris 4, 5 i 7) ------------------------------------


@pytest.mark.parametrize(
    ("verdict", "status"), [(ALLOW, APPROVED), (FLAGGED, IN_REVIEW)]
)
@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c4_c5_apply_resolves_a_pending_message(
    kind: ContentKind, verdict: Verdict, status: ModerationStatus, env: Env
) -> None:
    # TG-81 criteris 4 i 5: allow -> approved, flagged -> in review.
    message_id = await _message(env, kind, PENDING)

    await env.content().apply(_item(kind, message_id), verdict, now=APPLIED_AT)

    assert await env.message_row(kind, message_id) == (
        status.value,
        "Missatge pending",
    )


@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c7_a_second_apply_does_not_change_the_first_result(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 7: a message that is no longer pending is not resolved again.
    message_id = await _message(env, kind, PENDING)
    content = env.content()

    await content.apply(_item(kind, message_id), FLAGGED, now=APPLIED_AT)
    await content.apply(_item(kind, message_id), ALLOW, now=APPLIED_AT)

    assert await env.message_row(kind, message_id) == ("in_review", "Missatge pending")


@pytest.mark.parametrize("status", [APPROVED, IN_REVIEW])
@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c7_apply_to_a_resolved_message_changes_nothing(
    kind: ContentKind, status: ModerationStatus, env: Env
) -> None:
    # TG-81 criteri 7
    message_id = await _message(env, kind, status)
    verdict = FLAGGED if status is APPROVED else ALLOW

    await env.content().apply(_item(kind, message_id), verdict, now=APPLIED_AT)

    assert await env.message_row(kind, message_id) == (
        status.value,
        f"Missatge {status.value}",
    )


@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_c5_apply_resolves_a_hidden_message(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 5: hiding (TG-740) is independent of the moderation status.
    message_id = await _message(env, kind, PENDING)
    await env.execute(HIDE[kind], id=message_id)

    await env.content().apply(_item(kind, message_id), FLAGGED, now=APPLIED_AT)

    assert await env.message_row(kind, message_id) == ("in_review", "Missatge pending")


# --- apply: deleted content and the queue (criteris 7 i 14) -----------------


@pytest.mark.parametrize("verdict", list(Verdict))
@pytest.mark.parametrize("kind", KINDS)
async def test_tg81_c7_apply_to_a_deleted_content_does_nothing(
    kind: ContentKind, verdict: Verdict, env: Env
) -> None:
    # TG-81 criteri 7: no exception; the worker completes the orphan item.
    if kind is POST:
        content_id = (await _post(env)).id
    else:
        content_id = await _message(env, kind, PENDING)
    await env.execute(DELETE_CONTENT[kind], id=content_id)

    await env.content().apply(_item(kind, content_id), verdict, now=APPLIED_AT)

    if kind is POST:
        async with env.engine.connect() as connection:
            assert (
                await connection.execute(STORED_POST, {"id": content_id})
            ).first() is None
    else:
        assert await env.message_row(kind, content_id) is None


@pytest.mark.parametrize("kind", KINDS)
async def test_tg81_c14_apply_leaves_the_queue_to_the_worker(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 criteri 14: removing the item is the job of complete().
    if kind is POST:
        content_id = (await _post(env)).id
    else:
        content_id = await _message(env, kind, PENDING)
    assert await env.queued(content_id) == [(kind.value, 1)]

    await env.content().apply(_item(kind, content_id), ALLOW, now=APPLIED_AT)

    assert await env.queued(content_id) == [(kind.value, 1)]


# --- Race: two edits made from the same persisted version -------------------
#
# The version does not identify a text if two edits read the same one: both would
# write ``v + 1``, the queue (unique per content, kind and version) would keep only
# the first item and the worker would publish the second text without evaluating it
# (ADR-0041: never approved by default). The write is a compare-and-swap on the
# version that was read, so the second edit of a version is stale.


async def test_tg81_c6_a_second_edit_from_the_same_version_is_stale_and_changes_nothing(
    env: Env,
) -> None:
    # TG-81 criteri 6: the second edit has the newer write time, so last-write-wins
    # alone would accept it; only the version it was made from rejects it.
    post = await _post(env, moderation_status=APPROVED)
    first = post.submit_edit("Text A", at=post.updated_at + timedelta(minutes=1))
    second = post.submit_edit("Text B", at=post.updated_at + timedelta(minutes=2))
    await env.posts.update(first, expected_version=post.version)

    with pytest.raises(StaleWriteError):
        await env.posts.update(second, expected_version=post.version)

    stored = await env.post_row(post.id)
    assert (stored["version"], stored["pending_revision_text"]) == (2, "Text A")
    assert await env.queued(post.id) == [(POST.value, 2)]


@pytest.mark.parametrize(
    "older_first", [True, False], ids=["older_first", "newer_first"]
)
async def test_tg81_c6_of_two_concurrent_edits_from_the_same_version_only_one_is_saved(
    older_first: bool, env: Env
) -> None:
    # TG-81 criteri 6: real concurrency; the row lock serialises the two UPDATEs and
    # the loser checks the version against the row the winner left. If the newer
    # edit arrives first, last-write-wins alone already rejects the older one.
    post = await _post(env, moderation_status=APPROVED)
    edits = [
        post.submit_edit("Text A", at=post.updated_at + timedelta(minutes=1)),
        post.submit_edit("Text B", at=post.updated_at + timedelta(minutes=2)),
    ]
    if not older_first:
        edits.reverse()

    results = await asyncio.gather(
        *(env.posts.update(edit, expected_version=post.version) for edit in edits),
        return_exceptions=True,
    )

    assert sum(isinstance(result, Post) for result in results) == 1, results
    assert sum(isinstance(result, StaleWriteError) for result in results) == 1, results
    stored = await env.post_row(post.id)
    winner = next(result for result in results if isinstance(result, Post))
    assert stored["pending_revision_text"] == winner.pending_revision.text  # type: ignore[union-attr]
    assert await env.queued(post.id) == [(POST.value, 2)]


async def test_tg81_c6_the_worker_publishes_the_text_it_evaluated_not_a_later_edit(
    env: Env,
) -> None:
    # TG-81 criteris 6 i 7: the scenario of the review. The worker loads text A;
    # the second edit from the same version (B) must not reach the row, so the
    # verdict of A is applied to A.
    post = await _post(env, moderation_status=APPROVED)
    first = post.submit_edit("Text A", at=post.updated_at + timedelta(minutes=1))
    second = post.submit_edit("Text B", at=post.updated_at + timedelta(minutes=2))
    await env.posts.update(first, expected_version=post.version)
    content = env.content()
    item = _item(POST, post.id, first.version)
    assert await content.load(item) == ModerationTarget(text="Text A")

    with pytest.raises(StaleWriteError):
        await env.posts.update(second, expected_version=post.version)
    await content.apply(item, ALLOW, now=APPLIED_AT)

    stored = await env.post_row(post.id)
    assert stored["text"] == "Text A"
    assert stored["pending_revision_text"] is None
