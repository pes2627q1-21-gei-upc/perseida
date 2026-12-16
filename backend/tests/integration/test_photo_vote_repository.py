"""SqlPhotoVoteRepository against PostgreSQL (TG-67): one vote per (event, user), the
tallies only count visible photos, and deleting a post deletes its votes."""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.events.models import EventCategory, EventDraft, EventSourceName
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import Post, PostAuthor
from app.domain.posts.votes import PhotoTally, PhotoVote
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.photo_vote_repository import SqlPhotoVoteRepository
from app.infrastructure.posts.repository import SqlPostRepository
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 9, 20, 0, tzinfo=UTC)
# The users and events of these tests; their posts and votes go with them (CASCADE).
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE 'vote-%@test.cat')"
    ),
    text("DELETE FROM users WHERE email LIKE 'vote-%@test.cat'"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE 'test-vote-%'"),
)


@pytest.fixture(scope="module")
def _migrated() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_migrated: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def factory(_migrated: None) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(DatabaseSettings().database_url)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        yield session_factory
    finally:
        async with session_factory() as session:
            for statement in DELETE_OWN_ROWS:
                await session.execute(statement)
            await session.commit()
        await engine.dispose()


async def _user(factory: async_sessionmaker[AsyncSession], name: str) -> User:
    user = User.create(
        google_sub=f"sub-{uuid.uuid4()}",
        email=f"vote-{uuid.uuid4()}@test.cat",
        display_name=name,
    )
    return await SqlUserRepository(factory).add(user)


async def _event_id(factory: async_sessionmaker[AsyncSession]) -> uuid.UUID:
    external_id = f"test-vote-{uuid.uuid4()}"
    events = SqlEventRepository(factory)
    await events.upsert_many(
        [
            EventDraft(
                source=EventSourceName.CATALOG,
                external_id=external_id,
                title="Perseides",
                summary="Pluja d'estels",
                category=EventCategory.METEOR_SHOWER,
                starts_at=NOW,
                ends_at=NOW + timedelta(hours=4),
            )
        ]
    )
    async with factory() as session:
        event_id = (
            await session.execute(
                text("SELECT id FROM astronomical_events WHERE external_id = :e"),
                {"e": external_id},
            )
        ).scalar_one()
    return uuid.UUID(str(event_id))


async def _photo(
    factory: async_sessionmaker[AsyncSession],
    event_id: uuid.UUID,
    author: User,
    minutes: int = 0,
    image: bool = True,
) -> Post:
    post = Post.create(
        event_id=event_id,
        author=PostAuthor(id=author.id, name=author.display_name),
        text="Perseids",
        image_path=f"posts/{uuid.uuid4()}.jpg" if image else None,
        now=NOW + timedelta(minutes=minutes),
    ).model_copy(update={"moderation_status": ModerationStatus.APPROVED})
    return await SqlPostRepository(factory).create(post)


def _vote(event_id: uuid.UUID, user: User, post: Post) -> PhotoVote:
    return PhotoVote(event_id=event_id, user_id=user.id, post_id=post.id, voted_at=NOW)


async def test_tg67_a_new_vote_replaces_the_old_one_of_the_same_person(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me = await _user(factory, "Laia"), await _user(factory, "Jo")
    first = await _photo(factory, event_id, laia)
    second = await _photo(factory, event_id, laia, minutes=5)
    votes = SqlPhotoVoteRepository(factory)

    await votes.cast(_vote(event_id, me, first))
    await votes.cast(_vote(event_id, me, second))

    assert await votes.tallies(event_id, me.id, [first.id, second.id]) == [
        PhotoTally(
            post_id=second.id, created_at=second.created_at, votes=1, voted_by_me=True
        )
    ]


async def test_tg67_tallies_count_every_vote_and_mark_the_viewers(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me, pau = (
        await _user(factory, "Laia"),
        await _user(factory, "Jo"),
        await _user(factory, "Pau"),
    )
    photo = await _photo(factory, event_id, laia)
    votes = SqlPhotoVoteRepository(factory)
    await votes.cast(_vote(event_id, me, photo))
    await votes.cast(_vote(event_id, pau, photo))

    [mine] = await votes.tallies(event_id, me.id, [photo.id])
    [lauras] = await votes.tallies(event_id, laia.id, [photo.id])

    assert (mine.votes, mine.voted_by_me) == (2, True)
    assert (lauras.votes, lauras.voted_by_me) == (2, False)


async def test_tg67_withdrawing_removes_only_that_vote(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me, pau = (
        await _user(factory, "Laia"),
        await _user(factory, "Jo"),
        await _user(factory, "Pau"),
    )
    photo = await _photo(factory, event_id, laia)
    votes = SqlPhotoVoteRepository(factory)
    await votes.cast(_vote(event_id, me, photo))
    await votes.cast(_vote(event_id, pau, photo))

    await votes.withdraw(event_id, me.id)
    await votes.withdraw(event_id, me.id)

    [tally] = await votes.tallies(event_id, me.id, [photo.id])
    assert (tally.votes, tally.voted_by_me) == (1, False)


async def test_tg67_hidden_posts_do_not_count_and_deleted_posts_lose_their_votes(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me, pau = (
        await _user(factory, "Laia"),
        await _user(factory, "Jo"),
        await _user(factory, "Pau"),
    )
    hidden = await _photo(factory, event_id, laia)
    deleted = await _photo(factory, event_id, laia, minutes=5)
    votes = SqlPhotoVoteRepository(factory)
    await votes.cast(_vote(event_id, me, hidden))
    await votes.cast(_vote(event_id, pau, deleted))

    async with factory() as session:
        await session.execute(
            text("UPDATE posts SET hidden_at = now() WHERE id = :id"), {"id": hidden.id}
        )
        await session.commit()
    await SqlPostRepository(factory).delete(deleted.id)

    assert await votes.tallies(event_id, me.id, [hidden.id, deleted.id]) == []
    assert await votes.best(event_id, me.id) is None
    async with factory() as session:
        left = (
            await session.execute(
                text("SELECT count(*) FROM photo_votes WHERE post_id = :id"),
                {"id": deleted.id},
            )
        ).scalar_one()
    assert left == 0


async def test_tg67_votes_of_another_event_do_not_count(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id, other_event = await _event_id(factory), await _event_id(factory)
    laia, me = await _user(factory, "Laia"), await _user(factory, "Jo")
    photo = await _photo(factory, other_event, laia)
    votes = SqlPhotoVoteRepository(factory)
    await votes.cast(_vote(other_event, me, photo))

    assert await votes.tallies(event_id, me.id, [photo.id]) == []
    assert await votes.best(event_id, me.id) is None


# --- Review of PR #286 -------------------------------------------------------------


async def test_tg67_only_the_posts_asked_for_are_tallied(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me = await _user(factory, "Laia"), await _user(factory, "Jo")
    on_page = await _photo(factory, event_id, laia)
    elsewhere = await _photo(factory, event_id, laia, minutes=5)
    votes = SqlPhotoVoteRepository(factory)
    await votes.cast(_vote(event_id, me, elsewhere))
    await votes.cast(_vote(event_id, laia, on_page))

    [tally] = await votes.tallies(event_id, me.id, [on_page.id])

    assert tally.post_id == on_page.id
    assert await votes.tallies(event_id, me.id, []) == []


async def test_tg67_the_best_photo_is_chosen_in_the_query(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me, pau, anna = (
        await _user(factory, "Laia"),
        await _user(factory, "Jo"),
        await _user(factory, "Pau"),
        await _user(factory, "Anna"),
    )
    oldest = await _photo(factory, event_id, laia)
    tied = await _photo(factory, event_id, laia, minutes=5)
    most = await _photo(factory, event_id, laia, minutes=10)
    votes = SqlPhotoVoteRepository(factory)
    await votes.cast(_vote(event_id, me, oldest))
    await votes.cast(_vote(event_id, pau, tied))

    # A tie goes to the oldest photo.
    tie = await votes.best(event_id, me.id)
    assert tie == PhotoTally(
        post_id=oldest.id, created_at=oldest.created_at, votes=1, voted_by_me=True
    )

    await votes.cast(_vote(event_id, anna, most))
    await votes.cast(_vote(event_id, me, most))

    best = await votes.best(event_id, pau.id)
    assert best == PhotoTally(
        post_id=most.id, created_at=most.created_at, votes=2, voted_by_me=False
    )


async def test_tg67_voting_a_photo_deleted_meanwhile_is_post_not_found(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me = await _user(factory, "Laia"), await _user(factory, "Jo")
    photo = await _photo(factory, event_id, laia)
    await SqlPostRepository(factory).delete(photo.id)

    with pytest.raises(NotFoundError) as error:
        await SqlPhotoVoteRepository(factory).cast(_vote(event_id, me, photo))

    assert error.value.code == POST_NOT_FOUND


async def test_tg67_an_unreachable_database_is_reported_as_unavailable() -> None:
    dead = create_async_engine("postgresql+asyncpg://u:p@127.0.0.1:1/none")
    votes = SqlPhotoVoteRepository(async_sessionmaker(dead, expire_on_commit=False))
    one, event_id, post_id = uuid.uuid7(), uuid.uuid7(), uuid.uuid7()
    vote = PhotoVote(event_id=event_id, user_id=one, post_id=post_id, voted_at=NOW)
    calls = [
        votes.cast(vote),
        votes.withdraw(event_id, one),
        votes.tallies(event_id, one, [post_id]),
        votes.best(event_id, one),
    ]
    try:
        for call in calls:
            with pytest.raises(ExternalServiceError) as error:
                await call
            assert error.value.code == DATABASE_UNAVAILABLE
    finally:
        await dead.dispose()


async def test_tg877_cast_tells_whether_the_vote_is_new_for_that_photo(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    event_id = await _event_id(factory)
    laia, me = await _user(factory, "Laia"), await _user(factory, "Jo")
    first = await _photo(factory, event_id, laia)
    second = await _photo(factory, event_id, laia, minutes=1)
    votes = SqlPhotoVoteRepository(factory)

    assert await votes.cast(_vote(event_id, me, first)) is True
    assert await votes.cast(_vote(event_id, me, first)) is False
    assert await votes.cast(_vote(event_id, me, second)) is True
    await votes.withdraw(event_id, me.id)
    assert await votes.cast(_vote(event_id, me, second)) is True
