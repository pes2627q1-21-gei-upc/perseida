"""SqlPostRepository saves and reads status, version and pending revision (TG-81, 2/8).

Criteria 6, 8 and 14 of the US: a post keeps its moderation status, its version and the
edit waiting for review across create, update and reads. Task 3/8: saving a version
that awaits a verdict queues it in ``moderation_queue`` in the same transaction. Same
fixtures as ``test_post_repository`` (real PostgreSQL, own rows only).
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import Insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.moderation.models import ContentKind
from app.domain.posts.models import Post, PostAuthor, PostRevision
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.persistence.moderation_queue import (
    ModerationQueueRow,
    enqueue_statement,
)
from app.infrastructure.posts import repository as post_repository
from app.infrastructure.posts.repository import SqlPostRepository
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.test_post_repository import (  # noqa: F401
    _create_test_event,
    _create_test_user,
    _migrated,
    _preexisting_data_is_kept,
    event_repo,
    post_repo,
    session_factory,
    user_repo,
)

STORED = text(
    "SELECT moderation_status, version, pending_revision_text,"
    " pending_revision_status FROM posts WHERE id = :id"
)
PENDING = ModerationStatus.PENDING
APPROVED = ModerationStatus.APPROVED
IN_REVIEW = ModerationStatus.IN_REVIEW
QUEUE_VERSION_CHECK = "ck_moderation_queue_version"


async def _post(
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    **changes: Any,
) -> Post:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Laia")
    event = await _create_test_event(event_repo)
    post = Post.create(
        event_id=event.id,
        author=PostAuthor(id=user.id, name=user.display_name),
        text="Primera observació!",
    )
    return post.model_copy(update=changes)


async def _queued(
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
    post: Post,
) -> list[tuple[str, uuid.UUID, int]]:
    """Rows of the moderation queue for ``post``, in arrival order."""
    statement = (
        select(ModerationQueueRow)
        .where(col(ModerationQueueRow.content_id) == post.id)
        .order_by(col(ModerationQueueRow.id))
    )
    async with session_factory() as session:
        rows = (await session.execute(statement)).scalars().all()
    return [(row.content_type, row.content_id, row.version) for row in rows]


def _invalid_enqueue(kind: ContentKind, content_id: uuid.UUID, version: int) -> Insert:
    # Version 0 breaks the CHECK of moderation_queue: a real failure of the queue
    # insert, inside the transaction of the post.
    return enqueue_statement(kind, content_id, 0)


async def _stored(
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
    post: Post,
) -> tuple[Any, ...]:
    async with session_factory() as session:
        row = (await session.execute(STORED, {"id": post.id})).one()
    return tuple(row)


@pytest.mark.parametrize(
    ("status", "version"), [(PENDING, 1), (APPROVED, 3), (IN_REVIEW, 2)]
)
async def test_tg81_c6_create_stores_status_and_version(
    status: ModerationStatus,
    version: int,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=status, version=version)

    await post_repo.create(post)

    assert await _stored(session_factory, post) == (status.value, version, None, None)


@pytest.mark.parametrize(
    ("status", "version"), [(PENDING, 1), (APPROVED, 3), (IN_REVIEW, 2)]
)
async def test_tg81_c8_status_and_version_round_trip_by_id_and_by_event(
    status: ModerationStatus,
    version: int,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=status, version=version)
    await post_repo.create(post)

    assert post.event_id is not None
    by_id = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(post.event_id, reader_id=post.author.id)

    assert by_id is not None
    assert (by_id.moderation_status, by_id.version) == (status, version)
    assert [(p.moderation_status, p.version) for p in page.posts] == [(status, version)]


@pytest.mark.parametrize("status", [PENDING, IN_REVIEW])
async def test_tg81_c14_pending_revision_round_trips_by_id_and_by_event(
    status: ModerationStatus,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    revision = PostRevision(text="Text nou en revisió", status=status)
    post = await _post(
        user_repo,
        event_repo,
        moderation_status=APPROVED,
        version=2,
        pending_revision=revision,
    )

    await post_repo.create(post)

    assert await _stored(session_factory, post) == (
        "approved",
        2,
        "Text nou en revisió",
        status.value,
    )
    assert post.event_id is not None
    by_id = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(post.event_id, reader_id=post.author.id)
    assert by_id is not None
    assert by_id.pending_revision == revision
    assert [p.pending_revision for p in page.posts] == [revision]


@pytest.mark.parametrize("status", [PENDING, APPROVED, IN_REVIEW])
async def test_tg81_c14_post_without_revision_reads_none(
    status: ModerationStatus,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=status)
    await post_repo.create(post)

    assert post.event_id is not None
    by_id = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(post.event_id, reader_id=post.author.id)

    assert by_id is not None
    assert by_id.pending_revision is None
    assert [p.pending_revision for p in page.posts] == [None]


async def test_tg81_c14_update_after_an_edit_replaces_the_revision_in_review(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    revision = PostRevision(text="Text nou en revisió", status=IN_REVIEW)
    post = await _post(
        user_repo,
        event_repo,
        moderation_status=APPROVED,
        version=4,
        pending_revision=revision,
    )
    await post_repo.create(post)

    await post_repo.update(
        post.submit_edit("Text corregit"), expected_version=post.version
    )

    assert await _stored(session_factory, post) == (
        "approved",
        5,
        "Text corregit",
        "pending",
    )
    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.text == "Primera observació!"
    assert fetched.edited_at is None
    assert (fetched.moderation_status, fetched.version) == (APPROVED, 5)
    assert fetched.pending_revision == PostRevision(
        text="Text corregit", status=PENDING
    )


@pytest.mark.parametrize("status", [PENDING, IN_REVIEW])
async def test_tg81_c8_update_after_an_edit_of_a_never_approved_post(
    status: ModerationStatus,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=status, version=2)
    await post_repo.create(post)

    await post_repo.update(
        post.submit_edit("Text corregit"), expected_version=post.version
    )

    assert await _stored(session_factory, post) == ("pending", 3, None, None)
    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.text == "Text corregit"
    assert fetched.edited_at is None


async def test_tg81_c14_update_writes_a_new_pending_revision_and_version(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=APPROVED)
    await post_repo.create(post)
    edited = post.submit_edit("Text nou pendent")

    await post_repo.update(edited, expected_version=post.version)

    assert await _stored(session_factory, post) == (
        "approved",
        2,
        "Text nou pendent",
        "pending",
    )
    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.text == "Primera observació!"
    assert fetched.version == 2
    assert fetched.pending_revision == PostRevision(
        text="Text nou pendent", status=PENDING
    )


async def test_tg81_c14_update_with_a_flagged_revision_stores_it_in_review(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=APPROVED)
    await post_repo.create(post)
    submitted = post.submit_edit("Text nou pendent")
    await post_repo.update(submitted, expected_version=post.version)

    await post_repo.update(
        submitted.apply_verdict(2, Verdict.FLAGGED), expected_version=submitted.version
    )

    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.pending_revision == PostRevision(
        text="Text nou pendent", status=IN_REVIEW
    )


async def test_tg81_c14_update_with_an_allowed_revision_publishes_it_and_clears_it(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=APPROVED)
    await post_repo.create(post)
    submitted = post.submit_edit("Text nou pendent")
    await post_repo.update(submitted, expected_version=post.version)

    await post_repo.update(
        submitted.apply_verdict(2, Verdict.ALLOW), expected_version=submitted.version
    )

    assert await _stored(session_factory, post) == ("approved", 2, None, None)
    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.text == "Text nou pendent"
    assert fetched.pending_revision is None


async def test_tg81_c8_update_stores_the_verdict_of_a_pending_post(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo)
    await post_repo.create(post)

    await post_repo.update(
        post.apply_verdict(1, Verdict.ALLOW), expected_version=post.version
    )

    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.moderation_status is APPROVED


# --- Encuament a la mateixa transacció (TG-81 3/8) ---


async def test_tg81_cua_creating_a_post_queues_its_first_version(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo)

    await post_repo.create(post)

    assert await _queued(session_factory, post) == [("post", post.id, 1)]


async def test_tg81_cua_an_edit_with_a_pending_revision_queues_the_new_version(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=APPROVED, version=3)
    await post_repo.create(post)
    edited = post.submit_edit("Text nou pendent")

    await post_repo.update(edited, expected_version=post.version)

    assert await _queued(session_factory, post) == [("post", post.id, 4)]


async def test_tg81_cua_an_edit_of_a_never_approved_post_queues_each_version(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo)
    await post_repo.create(post)

    await post_repo.update(
        post.submit_edit("Text corregit"), expected_version=post.version
    )

    assert await _queued(session_factory, post) == [
        ("post", post.id, 1),
        ("post", post.id, 2),
    ]


async def test_tg81_cua_going_back_to_the_approved_text_queues_nothing(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    revision = PostRevision(text="Text nou en revisió", status=IN_REVIEW)
    post = await _post(
        user_repo,
        event_repo,
        moderation_status=APPROVED,
        version=4,
        pending_revision=revision,
    )
    await post_repo.create(post)
    back = post.submit_edit("Primera observació!")
    assert back.awaiting_verdict is False

    await post_repo.update(back, expected_version=post.version)

    assert await _queued(session_factory, post) == []
    assert await _stored(session_factory, post) == ("approved", 5, None, None)


@pytest.mark.parametrize("verdict", list(Verdict))
async def test_tg81_cua_saving_a_verdict_queues_nothing_new(
    verdict: Verdict,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo)
    await post_repo.create(post)

    await post_repo.update(
        post.apply_verdict(1, verdict), expected_version=post.version
    )

    assert await _queued(session_factory, post) == [("post", post.id, 1)]


async def test_tg81_cua_a_post_that_cannot_be_saved_is_not_queued(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    # A missing event breaks the FK of posts: the queue row goes back with it.
    post = await _post(user_repo, event_repo, event_id=uuid.uuid7())

    with pytest.raises(IntegrityError):
        await post_repo.create(post)

    assert await post_repo.get_by_id(post.id) is None
    assert await _queued(session_factory, post) == []


async def test_tg81_cua_a_failed_queue_insert_rolls_the_new_post_back(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Guard: post and queue row share one transaction, so if the queue insert
    # fails the post is not stored either (no content left out of moderation).
    post = await _post(user_repo, event_repo)
    monkeypatch.setattr(post_repository, "enqueue_statement", _invalid_enqueue)

    with pytest.raises(IntegrityError) as exc_info:
        await post_repo.create(post)

    assert QUEUE_VERSION_CHECK in str(exc_info.value.orig)
    assert await post_repo.get_by_id(post.id) is None
    assert await _queued(session_factory, post) == []


async def test_tg81_cua_a_failed_queue_insert_rolls_the_edit_back(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Guard: the edit and its queue row share one transaction, so if the queue
    # insert fails the post keeps its previous version and nothing new is queued.
    post = await _post(user_repo, event_repo, moderation_status=APPROVED, version=3)
    await post_repo.create(post)
    monkeypatch.setattr(post_repository, "enqueue_statement", _invalid_enqueue)

    with pytest.raises(IntegrityError) as exc_info:
        await post_repo.update(
            post.submit_edit("Text nou pendent"), expected_version=post.version
        )

    assert QUEUE_VERSION_CHECK in str(exc_info.value.orig)
    assert await _stored(session_factory, post) == ("approved", 3, None, None)
    assert await _queued(session_factory, post) == []
