"""SqlPostRepository against PostgreSQL for real (TG-66, tasca 787): the
conditional UPDATE and DELETE of last-write-wins and the UNIQUE (author_id,
client_id) of an idempotent create, also under a race.

Real commits (the races need two sessions). Each test removes only its own users
and events, and with them their posts (ON DELETE CASCADE), and the queue rows of TG-81.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.domain.moderation.models import ContentKind, QueueItem
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import Post, PostAuthor
from app.domain.shared.errors import NotFoundError, StaleWriteError
from app.domain.shared.moderation import ModerationStatus, ReviewDecision, Verdict
from app.domain.users.models import User
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.repository import SqlPostRepository
from app.infrastructure.users.repository import SqlUserRepository
from app.main import build_moderated_content, build_moderation_reviews
from tests.integration.moderation_queue_cleanup import (
    queued_rows_removed,
    reviewed_rows_removed,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "post-lww"
NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
DELETE_OWN_ROWS = (
    text("DELETE FROM astronomical_events WHERE external_id LIKE :prefix"),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
)
COUNT_OF_CLIENT_ID = text("SELECT count(*) FROM posts WHERE client_id = :client_id")


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        # Saving a post queues it (TG-81); the queue has no FK, so its rows go by hand.
        async with queued_rows_removed("post"):
            yield engine
    finally:
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%"})
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def repo(sessions: async_sessionmaker[AsyncSession]) -> SqlPostRepository:
    return SqlPostRepository(sessions)


async def _author(sessions: async_sessionmaker[AsyncSession]) -> PostAuthor:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    user = await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )
    return PostAuthor(id=user.id, name=user.display_name)


async def _event_id(engine: AsyncEngine) -> uuid.UUID:
    async with engine.begin() as connection:
        result = await connection.execute(
            text(
                "INSERT INTO astronomical_events"
                " (source, external_id, title, summary, category, starts_at, ends_at)"
                " VALUES ('catalog', :external_id, 'Perseides', 'Pluja',"
                " 'meteor_shower', :starts_at, :ends_at) RETURNING id"
            ),
            {
                "external_id": f"{PREFIX}-{uuid.uuid4().hex}",
                "starts_at": NOW,
                "ends_at": NOW + timedelta(days=3),
            },
        )
        return uuid.UUID(str(result.scalar_one()))


@pytest.fixture
async def stored(
    repo: SqlPostRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> Post:
    post = Post.create(
        event_id=await _event_id(engine),
        author=await _author(sessions),
        text="Text original",
        now=NOW,
    )
    return await repo.create(post)


async def _count(engine: AsyncEngine, client_id: uuid.UUID) -> int:
    async with engine.connect() as connection:
        result = await connection.execute(COUNT_OF_CLIENT_ID, {"client_id": client_id})
        return int(result.scalar_one())


# --- updated_at -----------------------------------------------------------------


async def test_tg66_a_created_post_is_read_back_with_its_updated_at(
    repo: SqlPostRepository, stored: Post
) -> None:
    fetched = await repo.get_by_id(stored.id)

    assert fetched is not None
    assert fetched.updated_at == NOW


# --- conditional UPDATE ---------------------------------------------------------


@pytest.mark.parametrize(
    "delay", [timedelta(minutes=1), timedelta(0)], ids=["newer", "tie"]
)
async def test_tg66_an_update_not_older_than_the_stored_post_is_applied(
    repo: SqlPostRepository, stored: Post, delay: timedelta
) -> None:
    await repo.update(
        stored.submit_edit("Nou text", at=NOW + delay), expected_version=stored.version
    )

    fetched = await repo.get_by_id(stored.id)
    assert fetched is not None
    assert fetched.text == "Nou text"
    assert fetched.updated_at == NOW + delay
    # Not published yet: edited_at moves only when the edit is (TG-81).
    assert fetched.edited_at is None


async def test_tg66_an_update_older_than_the_stored_post_is_stale(
    repo: SqlPostRepository, stored: Post
) -> None:
    await repo.update(
        stored.submit_edit("Text nou", at=NOW + timedelta(minutes=5)),
        expected_version=stored.version,
    )
    current = await repo.get_by_id(stored.id)
    assert current is not None

    # Made from the stored version: only its write time is stale (TG-66).
    with pytest.raises(StaleWriteError) as error:
        await repo.update(
            current.submit_edit("Text antic", at=NOW + timedelta(minutes=1)),
            expected_version=current.version,
        )

    assert error.value.code == "STALE_WRITE"
    assert error.value.current == current
    assert await repo.get_by_id(stored.id) == current


async def test_tg66_an_update_of_a_missing_post_is_not_found(
    repo: SqlPostRepository, stored: Post
) -> None:
    await repo.delete(stored.id, at=NOW)

    with pytest.raises(NotFoundError) as error:
        await repo.update(
            stored.submit_edit("Massa tard", at=NOW + timedelta(minutes=1)),
            expected_version=stored.version,
        )

    assert error.value.code == POST_NOT_FOUND


# --- conditional DELETE ---------------------------------------------------------


@pytest.mark.parametrize(
    "delay", [timedelta(minutes=1), timedelta(0)], ids=["newer", "tie"]
)
async def test_tg66_a_delete_not_older_than_the_stored_post_removes_it(
    repo: SqlPostRepository, stored: Post, delay: timedelta
) -> None:
    await repo.delete(stored.id, at=NOW + delay)

    assert await repo.get_by_id(stored.id) is None


async def test_tg66_a_delete_older_than_the_stored_post_is_stale(
    repo: SqlPostRepository, stored: Post
) -> None:
    await repo.update(
        stored.submit_edit("Editat després", at=NOW + timedelta(minutes=5)),
        expected_version=stored.version,
    )
    current = await repo.get_by_id(stored.id)

    with pytest.raises(StaleWriteError) as error:
        await repo.delete(stored.id, at=NOW + timedelta(minutes=1))

    assert error.value.current == current
    assert await repo.get_by_id(stored.id) == current


async def test_tg66_a_delete_of_a_missing_post_is_not_found(
    repo: SqlPostRepository,
) -> None:
    with pytest.raises(NotFoundError) as error:
        await repo.delete(uuid.uuid7(), at=NOW)

    assert error.value.code == POST_NOT_FOUND


# --- races ----------------------------------------------------------------------


@pytest.mark.parametrize("newest_first", [True, False], ids=["newest", "oldest"])
async def test_tg66_of_two_concurrent_updates_from_one_version_only_one_is_saved(
    repo: SqlPostRepository, stored: Post, newest_first: bool
) -> None:
    # Both conditions are inside the UPDATE: whatever the order of arrival, the
    # second one finds the row the first left and is STALE_WRITE. Since TG-81 the
    # newest write does not win over an older one made from the same version: the
    # version it was made from is no longer the stored one (the queue and the
    # worker work per version).
    newest = stored.submit_edit("La més nova", at=NOW + timedelta(minutes=2))
    oldest = stored.submit_edit("La més antiga", at=NOW + timedelta(minutes=1))
    writes = [newest, oldest] if newest_first else [oldest, newest]

    results = await asyncio.gather(
        *(repo.update(write, expected_version=stored.version) for write in writes),
        return_exceptions=True,
    )

    saved = [result for result in results if isinstance(result, Post)]
    assert len(saved) == 1, results
    assert sum(isinstance(result, StaleWriteError) for result in results) == 1
    fetched = await repo.get_by_id(stored.id)
    assert fetched is not None
    assert fetched.text == saved[0].text
    assert fetched.updated_at == saved[0].updated_at


async def test_tg66_an_old_update_after_a_newer_one_is_stale(
    repo: SqlPostRepository, stored: Post
) -> None:
    await repo.update(
        stored.submit_edit("La més nova", at=NOW + timedelta(minutes=2)),
        expected_version=stored.version,
    )
    current = await repo.get_by_id(stored.id)
    assert current is not None

    with pytest.raises(StaleWriteError):
        await repo.update(
            current.submit_edit("La més antiga", at=NOW + timedelta(minutes=1)),
            expected_version=current.version,
        )

    fetched = await repo.get_by_id(stored.id)
    assert fetched is not None
    assert fetched.text == "La més nova"


# --- client_id ------------------------------------------------------------------


async def test_tg66_two_concurrent_creates_with_the_same_client_id_store_one_post(
    repo: SqlPostRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    author = await _author(sessions)
    event_id = await _event_id(engine)
    client_id = uuid.uuid4()
    one, two = (
        Post.create(
            event_id=event_id, author=author, text="Hola", now=NOW, client_id=client_id
        )
        for _ in range(2)
    )

    results = await asyncio.gather(repo.create(one), repo.create(two))

    assert results[0].id == results[1].id
    assert results[0].id in {one.id, two.id}
    assert await _count(engine, client_id) == 1


async def test_tg66_a_repeated_create_returns_the_stored_post(
    repo: SqlPostRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    author = await _author(sessions)
    event_id = await _event_id(engine)
    client_id = uuid.uuid4()
    first = await repo.create(
        Post.create(
            event_id=event_id, author=author, text="Hola", now=NOW, client_id=client_id
        )
    )

    again = await repo.create(
        Post.create(
            event_id=event_id, author=author, text="Hola", now=NOW, client_id=client_id
        )
    )

    assert again.id == first.id
    assert await _count(engine, client_id) == 1


async def test_tg66_the_client_id_of_another_author_does_not_collide(
    repo: SqlPostRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(engine)
    client_id = uuid.uuid4()

    mine = await repo.create(
        Post.create(
            event_id=event_id,
            author=await _author(sessions),
            text="Hola",
            now=NOW,
            client_id=client_id,
        )
    )
    theirs = await repo.create(
        Post.create(
            event_id=event_id,
            author=await _author(sessions),
            text="Hola",
            now=NOW,
            client_id=client_id,
        )
    )

    assert mine.id != theirs.id
    assert await _count(engine, client_id) == 2


async def test_tg66_posts_without_client_id_never_collide(
    repo: SqlPostRepository,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    author = await _author(sessions)
    event_id = await _event_id(engine)

    first = await repo.create(
        Post.create(event_id=event_id, author=author, text="Hola", now=NOW)
    )
    second = await repo.create(
        Post.create(event_id=event_id, author=author, text="Hola", now=NOW)
    )

    assert first.id != second.id
    assert await repo.get_by_id(second.id) is not None


@pytest.mark.parametrize(
    ("decision", "expected_status"),
    [
        (ReviewDecision.REJECT, ModerationStatus.REJECTED),
        (ReviewDecision.APPROVE, ModerationStatus.APPROVED),
    ],
    ids=["reject", "approve"],
)
async def test_tg812_update_rejects_stale_edit_after_moderation_review_resolves(
    repo: SqlPostRepository,
    stored: Post,
    engine: AsyncEngine,
    sessions: async_sessionmaker[AsyncSession],
    decision: ReviewDecision,
    expected_status: ModerationStatus,
) -> None:
    # 1. Put the stored post (v1) into in_review and read it for editing.
    moderator = await _author(sessions)
    async with reviewed_rows_removed():
        await build_moderated_content(sessions).apply(
            QueueItem(
                id=1,
                kind=ContentKind.POST,
                content_id=stored.id,
                version=stored.version,
                attempts=0,
                next_attempt_at=NOW,
            ),
            Verdict.FLAGGED,
            now=NOW,
        )
        async with engine.connect() as connection:
            review_id = await connection.scalar(
                text(
                    "SELECT id FROM moderation_review"
                    " WHERE content_id = :id AND version = :version"
                ),
                {"id": stored.id, "version": stored.version},
            )
        assert review_id is not None

        post = await repo.get_by_id(stored.id)
        assert post is not None
        assert post.moderation_status is ModerationStatus.IN_REVIEW
        assert post.version == 1
        updated = post.submit_edit(
            "Edició concurrent sobre versió en revisió",
            at=NOW + timedelta(minutes=1),
        )

        # 2. Before repo.update runs, the moderator resolves the review
        #    (changes moderation_status without changing version or updated_at).
        await build_moderation_reviews(sessions).resolve(
            review_id,
            decision,
            moderator_id=moderator.id,
            now=NOW + timedelta(minutes=2),
        )

        # 3. Updating from expected_version=1 must fail with StaleWriteError and
        #    preserve the resolved status in the database.
        with pytest.raises(StaleWriteError) as error:
            await repo.update(updated, expected_version=1)

        assert error.value.code == "STALE_WRITE"
        current = await repo.get_by_id(stored.id)
        assert current is not None
        assert current.moderation_status is expected_status
        assert current.version == 1
        assert current.text == stored.text
