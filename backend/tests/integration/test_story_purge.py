"""Purge of the expired 24-hour stories end to end (TG-68, task TG-840).

PostgreSQL for real (``SqlStoryRepository``, ``SqlEventRepository``) and real files
(``LocalImageStore`` on ``tmp_path``, folder ``stories``). The service clock is a
variable the tests move forward: nothing waits. Also the wiring of
``build_story_service``: rate limit counter and folder of the images.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from typing import Any, cast

import pytest
from PIL import Image
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.application.shared.errors import RateLimitedError
from app.application.stories.story_service import StoryService
from app.domain.stories.models import StoryAuthor
from app.domain.users.models import User
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.images.image_store import LocalImageStore
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.stories.config import StoriesSettings
from app.infrastructure.stories.dependencies import build_story_service
from app.infrastructure.stories.repository import SqlStoryRepository
from app.infrastructure.users.repository import SqlUserRepository
from tests.fakes.stories import FakeStoryRateLimiter
from tests.integration.isolation import row_counts
from tests.integration.moderation_queue_cleanup import queued_rows_removed
from tests.integration.test_alembic import _alembic_config

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 13, 22, 0, 0, tzinfo=UTC)
LIFETIME = timedelta(hours=24)
# The users and events of these tests; their stories go with them (ON DELETE CASCADE).
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE 'story-purge-%@test.cat')"
    ),
    text("DELETE FROM users WHERE email LIKE 'story-purge-%@test.cat'"),
    text(
        "DELETE FROM astronomical_events"
        " WHERE external_id LIKE 'test-story-purge-event-%'"
    ),
)
INSERT_EVENT = text(
    "INSERT INTO astronomical_events (source, external_id, title, summary,"
    " category, starts_at, ends_at) VALUES ('catalog', :external_id,"
    " 'Pluja d''estels Geminides', 'Observació de meteors', 'meteor_shower',"
    " :starts_at, :ends_at) RETURNING id"
)


class Clock:
    """The service clock; a test moves it by assigning ``now``."""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


class RecordingRedis:
    """Answers every counter increment with ``count`` and records the calls."""

    def __init__(self, count: int) -> None:
        self.count = count
        self.calls: list[tuple[Any, ...]] = []

    async def eval(self, *args: Any) -> int:
        self.calls.append(args)
        return self.count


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
        async with factory() as session:
            for statement in DELETE_OWN_ROWS:
                await session.execute(statement)
            await session.commit()
        await engine.dispose()


@pytest.fixture
def clock() -> Clock:
    return Clock(NOW)


@pytest.fixture
def story_repo(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlStoryRepository:
    return SqlStoryRepository(session_factory)


@pytest.fixture
def service(
    session_factory: async_sessionmaker[AsyncSession],
    story_repo: SqlStoryRepository,
    tmp_path: Path,
    clock: Clock,
) -> StoryService:
    return StoryService(
        story_repo,
        SqlEventRepository(session_factory),
        FakeStoryRateLimiter(),
        LocalImageStore(tmp_path, folder="stories"),
        now=clock,
    )


def _photo() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (32, 24), (20, 40, 90)).save(buffer, format="JPEG")
    return buffer.getvalue()


async def _author(factory: async_sessionmaker[AsyncSession]) -> StoryAuthor:
    user = User.create(
        google_sub=f"sub-{uuid.uuid4()}",
        email=f"story-purge-{uuid.uuid4()}@test.cat",
        display_name="Laia",
    )
    stored = await SqlUserRepository(factory).add(user)
    return StoryAuthor(id=stored.id, name=stored.display_name)


async def _event(factory: async_sessionmaker[AsyncSession]) -> uuid.UUID:
    async with factory() as session:
        event_id = await session.scalar(
            INSERT_EVENT,
            {
                "external_id": f"test-story-purge-event-{uuid.uuid4()}",
                "starts_at": NOW,
                "ends_at": NOW + timedelta(hours=4),
            },
        )
        await session.commit()
    assert isinstance(event_id, uuid.UUID)
    return event_id


async def test_tg840_an_expired_story_and_its_file_go_and_a_live_one_stays(
    service: StoryService,
    story_repo: SqlStoryRepository,
    session_factory: async_sessionmaker[AsyncSession],
    clock: Clock,
    tmp_path: Path,
) -> None:
    author = await _author(session_factory)
    event_id = await _event(session_factory)
    expired = await service.create_story(event_id, author, _photo())
    clock.now = NOW + timedelta(hours=12)
    alive = await service.create_story(event_id, author, _photo())

    clock.now = NOW + LIFETIME
    purged = await service.purge_expired()

    assert purged == 1
    assert await story_repo.get_by_id(expired.id) is None
    assert not (tmp_path / expired.image_path).exists()
    assert await story_repo.get_by_id(alive.id) == alive
    assert (tmp_path / alive.image_path).is_file()


async def test_tg840_an_expired_story_whose_file_is_already_gone_is_purged(
    service: StoryService,
    story_repo: SqlStoryRepository,
    session_factory: async_sessionmaker[AsyncSession],
    clock: Clock,
    tmp_path: Path,
) -> None:
    author = await _author(session_factory)
    event_id = await _event(session_factory)
    story = await service.create_story(event_id, author, _photo())
    (tmp_path / story.image_path).unlink()

    clock.now = NOW + LIFETIME + timedelta(minutes=1)
    purged = await service.purge_expired()

    assert purged == 1
    assert await story_repo.get_by_id(story.id) is None


async def test_tg840_a_second_purge_finds_nothing_left(
    service: StoryService,
    session_factory: async_sessionmaker[AsyncSession],
    clock: Clock,
    tmp_path: Path,
) -> None:
    author = await _author(session_factory)
    event_id = await _event(session_factory)
    for _ in range(2):
        await service.create_story(event_id, author, _photo())

    clock.now = NOW + LIFETIME
    first = await service.purge_expired()
    second = await service.purge_expired()

    assert (first, second) == (2, 0)
    assert list((tmp_path / "stories").iterdir()) == []


# --- orphan files (TG-843) ---


def _age(path: Path, modified: datetime) -> None:
    """Set the mtime of a file, as if it had been written at ``modified``."""
    stamp = modified.timestamp()
    os.utime(path, (stamp, stamp))


def _stray_file(tmp_path: Path, modified: datetime) -> Path:
    """A file of the stories folder that no row points at."""
    target = tmp_path / "stories" / f"{uuid.uuid7()}.jpg"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(_photo())
    _age(target, modified)
    return target


async def test_tg843_purge_deletes_an_old_file_without_a_row(
    service: StoryService, tmp_path: Path
) -> None:
    orphan = _stray_file(tmp_path, NOW - timedelta(days=2))

    purged = await service.purge_expired()

    assert purged == 0
    assert not orphan.exists()


async def test_tg843_purge_keeps_an_old_file_whose_row_is_not_expired(
    service: StoryService,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    author = await _author(session_factory)
    event_id = await _event(session_factory)
    story = await service.create_story(event_id, author, _photo())
    _age(tmp_path / story.image_path, NOW - timedelta(days=2))

    await service.purge_expired()

    assert (tmp_path / story.image_path).is_file()


async def test_tg843_purge_keeps_a_recent_file_without_a_row(
    service: StoryService, tmp_path: Path
) -> None:
    # Inside the one hour grace after the lifetime: it may be a story being published.
    young = _stray_file(tmp_path, NOW - LIFETIME - timedelta(minutes=30))
    brand_new = _stray_file(tmp_path, NOW)

    await service.purge_expired()

    assert young.is_file()
    assert brand_new.is_file()


async def test_tg843_purge_deletes_the_file_a_deleted_event_left_behind(
    service: StoryService,
    story_repo: SqlStoryRepository,
    session_factory: async_sessionmaker[AsyncSession],
    clock: Clock,
    tmp_path: Path,
) -> None:
    author = await _author(session_factory)
    event_id = await _event(session_factory)
    story = await service.create_story(event_id, author, _photo())
    async with session_factory() as session:
        await session.execute(
            text("DELETE FROM astronomical_events WHERE id = :id"), {"id": event_id}
        )
        await session.commit()
    # ON DELETE CASCADE removed the row, not the file.
    assert await story_repo.get_by_id(story.id) is None
    leftover = tmp_path / story.image_path
    assert leftover.is_file()

    clock.now = NOW + LIFETIME + timedelta(hours=2)
    _age(leftover, NOW)
    purged = await service.purge_expired()

    assert purged == 0
    assert not leftover.exists()


async def test_tg843_purge_leaves_the_posts_folder_alone(
    service: StoryService, tmp_path: Path
) -> None:
    post_image = tmp_path / "posts" / f"{uuid.uuid7()}.jpg"
    post_image.parent.mkdir(parents=True)
    post_image.write_bytes(_photo())
    _age(post_image, NOW - timedelta(days=30))

    await service.purge_expired()

    assert post_image.is_file()


# --- build_story_service ---------------------------------------------------------


async def test_tg840_the_built_service_keeps_images_in_the_stories_folder(
    session_factory: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    settings = StoriesSettings(_env_file=None, media_root=tmp_path)
    service = build_story_service(
        session_factory, cast(Redis, RecordingRedis(count=1)), settings
    )
    author = await _author(session_factory)
    event_id = await _event(session_factory)

    story = await service.create_story(event_id, author, _photo())

    assert story.image_path.startswith("stories/")
    assert (tmp_path / story.image_path).is_file()


async def test_tg840_the_built_service_limits_with_the_stories_counter(
    session_factory: async_sessionmaker[AsyncSession], tmp_path: Path
) -> None:
    settings = StoriesSettings(
        _env_file=None,
        stories_create_rate_limit=3,
        stories_create_rate_limit_window_seconds=30,
        media_root=tmp_path,
    )
    redis = RecordingRedis(count=4)  # one over the configured limit
    service = build_story_service(session_factory, cast(Redis, redis), settings)
    author = await _author(session_factory)
    event_id = await _event(session_factory)

    with pytest.raises(RateLimitedError):
        await service.create_story(event_id, author, _photo())

    [(_script, keys, key, window)] = redis.calls
    assert (keys, key, window) == (1, f"ratelimit:stories:{author.id}", 30)
    assert not (tmp_path / "stories").exists()
