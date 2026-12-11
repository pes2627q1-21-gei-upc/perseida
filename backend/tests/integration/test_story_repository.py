"""Storage of the 24-hour event stories against PostgreSQL for real (TG-68, TG-837).

``SqlStoryRepository`` fulfils the ``StoryRepository`` port: who sees which story
and until when is decided in one query (expiry, moderation status and author).
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.domain.shared.moderation import ModerationStatus
from app.domain.stories.models import EventStory, StoryAuthor
from app.domain.stories.ports import StoryRepository
from app.domain.users.models import User
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.stories.repository import SqlStoryRepository
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts
from tests.integration.moderation_queue_cleanup import queued_rows_removed
from tests.integration.test_alembic import _alembic_config

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 7, 21, 0, 0, tzinfo=UTC)
EMAIL_PREFIX = "story-"
EVENT_PREFIX = "test-story-event-"
# The users and events of these tests; their stories go with them (ON DELETE CASCADE).
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE 'story-%@test.cat')"
    ),
    text("DELETE FROM users WHERE email LIKE 'story-%@test.cat'"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE 'test-story-event-%'"),
)
INSERT_EVENT = text(
    "INSERT INTO astronomical_events (source, external_id, title, summary,"
    " category, starts_at, ends_at) VALUES ('catalog', :external_id,"
    " 'Pluja d''estels Geminides', 'Observació de meteors', 'meteor_shower',"
    " :starts_at, :ends_at) RETURNING id"
)


@pytest.fixture(scope="module")
def _migrated() -> None:
    command.upgrade(_alembic_config(), "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_migrated: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def session_factory(
    _migrated: None,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(DatabaseSettings().database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as session:
            await session.execute(text("TRUNCATE event_stories CASCADE"))
            await session.commit()
        # Saving a story queues it for moderation (TG-839): its rows go by hand.
        async with queued_rows_removed("story"):
            yield factory
    finally:
        # Leave no users behind: other modules count every row of ``users``.
        async with factory() as session:
            for statement in DELETE_OWN_ROWS:
                await session.execute(statement)
            await session.commit()
        await engine.dispose()


@pytest.fixture
def story_repo(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlStoryRepository:
    return SqlStoryRepository(session_factory)


@pytest.fixture
def user_repo(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlUserRepository:
    return SqlUserRepository(session_factory)


async def _user(user_repo: SqlUserRepository, name: str | None) -> StoryAuthor:
    user = User.create(
        google_sub=f"sub-{uuid.uuid4()}",
        email=f"{EMAIL_PREFIX}{uuid.uuid4()}@test.cat",
        display_name=name,
    )
    stored = await user_repo.add(user)
    return StoryAuthor(id=stored.id, name=stored.display_name)


async def _event(factory: async_sessionmaker[AsyncSession]) -> uuid.UUID:
    async with factory() as session:
        event_id = await session.scalar(
            INSERT_EVENT,
            {
                "external_id": f"{EVENT_PREFIX}{uuid.uuid4()}",
                "starts_at": NOW,
                "ends_at": NOW + timedelta(hours=4),
            },
        )
        await session.commit()
    assert isinstance(event_id, uuid.UUID)
    return event_id


def _story(
    event_id: uuid.UUID,
    author: StoryAuthor,
    *,
    created_at: datetime = NOW,
    status: ModerationStatus = ModerationStatus.APPROVED,
    image_path: str = "stories/lluna.jpg",
) -> EventStory:
    """A stored story as it would be read back: rehydrated with its own status."""
    return EventStory(
        id=uuid.uuid7(),
        event_id=event_id,
        author=author,
        image_path=image_path,
        created_at=created_at,
        expires_at=created_at + timedelta(hours=24),
        status=status,
    )


def test_tg68_the_sql_repository_fulfils_the_port(
    story_repo: SqlStoryRepository,
) -> None:
    port: StoryRepository = story_repo
    assert port is story_repo


# --- create and get_by_id ----------------------------------------------------


async def test_tg68_a_created_story_is_read_back_with_every_field(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Laia")
    event_id = await _event(session_factory)
    story = EventStory.create(
        event_id=event_id, author=author, image_path="stories/a.jpg", now=NOW
    )

    created = await story_repo.create(story)
    fetched = await story_repo.get_by_id(story.id)

    assert created == story
    assert fetched == story
    assert fetched is not None
    assert fetched.status is ModerationStatus.PENDING
    assert fetched.author == StoryAuthor(id=author.id, name="Laia")
    assert fetched.expires_at == NOW + timedelta(hours=24)


async def test_tg68_an_author_without_display_name_is_read_without_name(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # The email is personal data: it never stands in for the name (TG-628).
    author = await _user(user_repo, None)
    event_id = await _event(session_factory)
    story = await story_repo.create(_story(event_id, author))

    fetched = await story_repo.get_by_id(story.id)
    visible = await story_repo.list_visible(event_id, author.id, NOW)

    assert fetched is not None
    assert fetched.author.name is None
    assert [s.author.name for s in visible] == [None]


async def test_tg68_get_by_id_of_a_missing_story_is_none(
    story_repo: SqlStoryRepository,
) -> None:
    assert await story_repo.get_by_id(uuid.uuid7()) is None


async def test_tg68_get_by_id_finds_an_expired_story(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # The port finds it "expired or not": deleting or purging it needs it.
    author = await _user(user_repo, "Pau")
    event_id = await _event(session_factory)
    old = await story_repo.create(
        _story(event_id, author, created_at=NOW - timedelta(days=3))
    )

    assert await story_repo.get_by_id(old.id) == old


async def test_tg68_delete_removes_the_story(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Oriol")
    event_id = await _event(session_factory)
    story = await story_repo.create(_story(event_id, author))
    other = await story_repo.create(_story(event_id, author))

    await story_repo.delete(story.id)

    assert await story_repo.get_by_id(story.id) is None
    assert await story_repo.get_by_id(other.id) == other


async def test_tg68_deleting_a_missing_story_is_not_an_error(
    story_repo: SqlStoryRepository,
) -> None:
    await story_repo.delete(uuid.uuid7())


# --- list_visible: expiry ----------------------------------------------------


async def test_tg68_an_expired_story_is_never_listed(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Aina")
    event_id = await _event(session_factory)
    expired = await story_repo.create(
        _story(event_id, author, created_at=NOW - timedelta(hours=25))
    )
    alive = await story_repo.create(
        _story(event_id, author, created_at=NOW - timedelta(hours=23))
    )

    visible = await story_repo.list_visible(event_id, author.id, NOW)

    assert [s.id for s in visible] == [alive.id]
    assert expired.id not in {s.id for s in visible}


async def test_tg68_a_story_is_no_longer_listed_at_its_exact_expiry(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # expires_at == now: already expired (EventStory.is_expired uses >=).
    author = await _user(user_repo, "Aina")
    event_id = await _event(session_factory)
    story = await story_repo.create(_story(event_id, author))

    just_before = story.expires_at - timedelta(microseconds=1)
    assert [
        s.id for s in await story_repo.list_visible(event_id, author.id, just_before)
    ] == [story.id]
    assert await story_repo.list_visible(event_id, author.id, story.expires_at) == []


# --- list_visible: status and author -----------------------------------------


async def test_tg68_the_author_sees_her_pending_and_in_review_stories(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Marta")
    event_id = await _event(session_factory)
    stories = [
        await story_repo.create(
            _story(
                event_id,
                author,
                created_at=NOW - timedelta(minutes=n),
                status=status,
            )
        )
        for n, status in enumerate(
            (
                ModerationStatus.PENDING,
                ModerationStatus.IN_REVIEW,
                ModerationStatus.APPROVED,
            )
        )
    ]

    visible = await story_repo.list_visible(event_id, author.id, NOW)

    assert {s.id: s.status for s in visible} == {s.id: s.status for s in stories}


async def test_tg68_another_person_only_sees_the_approved_stories(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Marta")
    viewer = await _user(user_repo, "Joan")
    event_id = await _event(session_factory)
    approved = await story_repo.create(
        _story(event_id, author, status=ModerationStatus.APPROVED)
    )
    for status in (ModerationStatus.PENDING, ModerationStatus.IN_REVIEW):
        await story_repo.create(
            _story(
                event_id, author, created_at=NOW - timedelta(minutes=1), status=status
            )
        )

    visible = await story_repo.list_visible(event_id, viewer.id, NOW)

    assert [s.id for s in visible] == [approved.id]


async def test_tg68_an_expired_story_of_the_author_is_not_listed_to_her_either(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Marta")
    event_id = await _event(session_factory)
    await story_repo.create(
        _story(
            event_id,
            author,
            created_at=NOW - timedelta(hours=30),
            status=ModerationStatus.PENDING,
        )
    )

    assert await story_repo.list_visible(event_id, author.id, NOW) == []


async def test_tg68_only_the_stories_of_the_requested_event_are_listed(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Clara")
    event_id = await _event(session_factory)
    other_event_id = await _event(session_factory)
    mine = await story_repo.create(_story(event_id, author))
    await story_repo.create(_story(other_event_id, author))

    visible = await story_repo.list_visible(event_id, author.id, NOW)

    assert [s.id for s in visible] == [mine.id]


async def test_tg68_stories_are_listed_newest_first(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Clara")
    event_id = await _event(session_factory)
    oldest = await story_repo.create(
        _story(event_id, author, created_at=NOW - timedelta(hours=2))
    )
    newest = await story_repo.create(
        _story(event_id, author, created_at=NOW - timedelta(minutes=5))
    )
    middle = await story_repo.create(
        _story(event_id, author, created_at=NOW - timedelta(hours=1))
    )

    visible = await story_repo.list_visible(event_id, author.id, NOW)

    assert [s.id for s in visible] == [newest.id, middle.id, oldest.id]


async def test_tg68_stories_of_the_same_instant_are_ordered_by_id_descending(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Clara")
    event_id = await _event(session_factory)
    created = [await story_repo.create(_story(event_id, author)) for _ in range(3)]

    visible = await story_repo.list_visible(event_id, author.id, NOW)

    assert [s.id for s in visible] == sorted((s.id for s in created), reverse=True)


# --- list_expired --------------------------------------------------------------


async def test_tg68_list_expired_returns_every_expired_story_and_no_alive_one(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # Any status and any event: the purge removes them all.
    author = await _user(user_repo, "Nil")
    event_id = await _event(session_factory)
    other_event_id = await _event(session_factory)
    expired = [
        await story_repo.create(
            _story(
                ev,
                author,
                created_at=NOW - timedelta(hours=24 + n),
                status=status,
            )
        )
        for n, (ev, status) in enumerate(
            (
                (event_id, ModerationStatus.PENDING),
                (event_id, ModerationStatus.APPROVED),
                (other_event_id, ModerationStatus.IN_REVIEW),
            )
        )
    ]
    for ev in (event_id, other_event_id):
        await story_repo.create(
            _story(ev, author, created_at=NOW - timedelta(hours=23))
        )

    result = await story_repo.list_expired(NOW, 100)

    assert {s.id for s in result} == {s.id for s in expired}
    assert {s.id: s for s in result} == {s.id: s for s in expired}


async def test_tg68_list_expired_includes_a_story_at_its_exact_expiry(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Nil")
    event_id = await _event(session_factory)
    story = await story_repo.create(_story(event_id, author))

    assert (
        await story_repo.list_expired(story.expires_at - timedelta(microseconds=1), 100)
        == []
    )
    assert [s.id for s in await story_repo.list_expired(story.expires_at, 100)] == [
        story.id
    ]


async def test_tg68_list_expired_returns_at_most_limit_by_id_and_pages_after_one(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Nil")
    event_id = await _event(session_factory)
    created = [
        await story_repo.create(
            _story(event_id, author, created_at=NOW - timedelta(hours=25 + n))
        )
        for n in range(5)
    ]
    ids = sorted(s.id for s in created)

    first = await story_repo.list_expired(NOW, 2)
    second = await story_repo.list_expired(NOW, 2, after=first[-1].id)
    last = await story_repo.list_expired(NOW, 2, after=second[-1].id)

    assert [s.id for s in first] == ids[:2]
    assert [s.id for s in second] == ids[2:4]
    assert [s.id for s in last] == ids[4:]


# --- cascades ------------------------------------------------------------------


async def test_tg68_deleting_the_event_deletes_its_stories(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Bruna")
    event_id = await _event(session_factory)
    story = await story_repo.create(_story(event_id, author))

    async with session_factory() as session:
        await session.execute(
            text("DELETE FROM astronomical_events WHERE id = :id"), {"id": event_id}
        )
        await session.commit()

    assert await story_repo.get_by_id(story.id) is None


async def test_tg68_deleting_the_user_deletes_her_stories(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Bruna")
    event_id = await _event(session_factory)
    story = await story_repo.create(_story(event_id, author))

    async with session_factory() as session:
        await session.execute(
            text("DELETE FROM user_identities WHERE user_id = :id"), {"id": author.id}
        )
        await session.execute(
            text("DELETE FROM users WHERE id = :id"), {"id": author.id}
        )
        await session.commit()

    assert await story_repo.get_by_id(story.id) is None


# --- existing_image_paths (TG-843) ---


async def test_tg843_existing_image_paths_returns_only_the_ones_with_a_row(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Bruna")
    event_id = await _event(session_factory)
    one = await story_repo.create(_story(event_id, author, image_path="stories/a.jpg"))
    two = await story_repo.create(_story(event_id, author, image_path="stories/b.jpg"))
    await story_repo.create(_story(event_id, author, image_path="stories/c.jpg"))

    found = await story_repo.existing_image_paths(
        [one.image_path, two.image_path, "stories/orphan.jpg"]
    )

    assert found == {"stories/a.jpg", "stories/b.jpg"}


async def test_tg843_existing_image_paths_finds_rows_whatever_their_status_or_expiry(
    story_repo: SqlStoryRepository,
    user_repo: SqlUserRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    author = await _user(user_repo, "Bruna")
    event_id = await _event(session_factory)
    await story_repo.create(
        _story(
            event_id,
            author,
            created_at=NOW - timedelta(days=3),
            status=ModerationStatus.IN_REVIEW,
            image_path="stories/old-in-review.jpg",
        )
    )

    found = await story_repo.existing_image_paths(["stories/old-in-review.jpg"])

    assert found == {"stories/old-in-review.jpg"}


async def test_tg843_existing_image_paths_of_nothing_is_empty(
    story_repo: SqlStoryRepository,
) -> None:
    assert await story_repo.existing_image_paths([]) == set()


async def test_tg843_existing_image_paths_of_unknown_paths_is_empty(
    story_repo: SqlStoryRepository,
) -> None:
    assert await story_repo.existing_image_paths(["stories/nobody.jpg"]) == set()
