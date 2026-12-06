"""SqlPostRepository saves and reads status, version and pending revision (TG-81, 2/8).

Criteria 6, 8 and 14 of the US: a post keeps its moderation status, its version and the
edit waiting for review across create, update and reads; ``Post.edit`` does not change
them. Same fixtures as ``test_post_repository`` (real PostgreSQL, own rows only).
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.posts.models import Post, PostAuthor, PostRevision
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.infrastructure.events.repository import SqlEventRepository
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

    by_id = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(post.event_id)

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
    by_id = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(post.event_id)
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

    by_id = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(post.event_id)

    assert by_id is not None
    assert by_id.pending_revision is None
    assert [p.pending_revision for p in page.posts] == [None]


async def test_tg81_c8_update_after_edit_keeps_status_version_and_revision(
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

    await post_repo.update(post.edit("Text corregit"))

    assert await _stored(session_factory, post) == (
        "approved",
        4,
        "Text nou en revisió",
        "in_review",
    )
    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.text == "Text corregit"
    assert fetched.edited_at is not None
    assert (fetched.moderation_status, fetched.version) == (APPROVED, 4)
    assert fetched.pending_revision == revision


@pytest.mark.parametrize("status", [PENDING, IN_REVIEW])
async def test_tg81_c8_update_after_edit_keeps_a_non_approved_status(
    status: ModerationStatus,
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=status, version=2)
    await post_repo.create(post)

    await post_repo.update(post.edit("Text corregit"))

    assert await _stored(session_factory, post) == (status.value, 2, None, None)


async def test_tg81_c14_update_writes_a_new_pending_revision_and_version(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    post = await _post(user_repo, event_repo, moderation_status=APPROVED)
    await post_repo.create(post)
    edited = post.submit_edit("Text nou pendent")

    await post_repo.update(edited)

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
    await post_repo.update(submitted)

    await post_repo.update(submitted.apply_verdict(2, Verdict.FLAGGED))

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
    await post_repo.update(submitted)

    await post_repo.update(submitted.apply_verdict(2, Verdict.ALLOW))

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

    await post_repo.update(post.apply_verdict(1, Verdict.ALLOW))

    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.moderation_status is APPROVED
