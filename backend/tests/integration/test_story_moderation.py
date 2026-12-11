"""The 24-hour stories in the moderation queue, against PostgreSQL for real
(TG-68, task TG-839).

Criterion 3: a new story enters the queue of #81 in the same transaction that saves
it; the worker sees it through ``ModeratedContent`` (built by ``app.main``), which
gives it the image only and writes the verdict. A story deleted or expired before
its evaluation ignores the verdict without error. The migration lets the queue take
the ``story`` kind and undoes it (ADR-0023, ADR-0025).
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import asyncpg  # type: ignore[import-untyped]
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.domain.moderation.models import ContentKind, ModerationTarget, QueueItem
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.domain.stories.models import EventStory, StoryAuthor
from app.domain.users.models import User
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.stories.repository import SqlStoryRepository
from app.infrastructure.users.repository import SqlUserRepository
from app.main import build_moderated_content
from tests.integration.isolation import row_counts
from tests.integration.moderation_queue_cleanup import queued_rows_removed
from tests.integration.test_alembic import _alembic_config, _fetch

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

STORY = ContentKind.STORY
IMAGE = "stories/0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.webp"
EMAIL_PREFIX = "storymod-"
EVENT_PREFIX = "test-storymod-event-"
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE 'storymod-%@test.cat')"
    ),
    text("DELETE FROM users WHERE email LIKE 'storymod-%@test.cat'"),
    text(
        "DELETE FROM astronomical_events WHERE external_id LIKE 'test-storymod-event-%'"
    ),
)
INSERT_EVENT = text(
    "INSERT INTO astronomical_events (source, external_id, title, summary,"
    " category, starts_at, ends_at) VALUES ('catalog', :external_id,"
    " 'Eclipsi de Lluna', 'Observació', 'lunar', now(), now()) RETURNING id"
)
QUEUED = text(
    "SELECT content_type, version FROM moderation_queue WHERE content_id = :id"
)
STATUS = text("SELECT status FROM event_stories WHERE id = :id")


@pytest.fixture(scope="module")
def _migrated() -> None:
    command.upgrade(_alembic_config(), "head")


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
        async with queued_rows_removed(STORY.value):
            yield session_factory
    finally:
        async with session_factory() as session:
            for statement in DELETE_OWN_ROWS:
                await session.execute(statement)
            await session.commit()
        await engine.dispose()


async def _story(
    factory: async_sessionmaker[AsyncSession], *, created_at: datetime | None = None
) -> EventStory:
    """A story saved through its repository, as the service does."""
    user = await SqlUserRepository(factory).add(
        User.create(
            google_sub=f"sub-{uuid.uuid4()}",
            email=f"{EMAIL_PREFIX}{uuid.uuid4()}@test.cat",
            display_name="Laia",
        )
    )
    async with factory() as session:
        event_id = await session.scalar(
            INSERT_EVENT, {"external_id": f"{EVENT_PREFIX}{uuid.uuid4()}"}
        )
        await session.commit()
    assert isinstance(event_id, uuid.UUID)
    story = EventStory.create(
        event_id=event_id,
        author=StoryAuthor(id=user.id, name=user.display_name),
        image_path=IMAGE,
        now=created_at or datetime.now(UTC),
    )
    return await SqlStoryRepository(factory).create(story)


def _item(story_id: uuid.UUID) -> QueueItem:
    # The adapter never looks at the id, the attempts or the time of the item.
    return QueueItem(
        id=1,
        kind=STORY,
        content_id=story_id,
        version=1,
        attempts=0,
        next_attempt_at=datetime.now(UTC),
    )


async def _status(
    factory: async_sessionmaker[AsyncSession], story_id: uuid.UUID
) -> str:
    async with factory() as session:
        status = await session.scalar(STATUS, {"id": story_id})
    assert isinstance(status, str)
    return status


# --- Encuament (criteri 3) -----------------------------------------------------


async def test_tg839_a_new_story_is_queued_with_its_row(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    # TG-68 criteri 3: la foto entra a la cua de #81 com a pendent
    story = await _story(factory)

    async with factory() as session:
        queued = (await session.execute(QUEUED, {"id": story.id})).all()

    assert [tuple(row) for row in queued] == [("story", 1)]
    assert await _status(factory, story.id) == "pending"


# --- load ------------------------------------------------------------------------


async def test_tg839_the_worker_gets_the_image_of_a_pending_story_and_no_text(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    story = await _story(factory)

    target = await build_moderated_content(factory).load(_item(story.id))

    assert target == ModerationTarget(image_path=IMAGE)


async def test_tg839_a_deleted_story_has_nothing_to_moderate(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    # TG-839: esborrada abans de l'avaluació -> s'ignora sense error
    story = await _story(factory)
    await SqlStoryRepository(factory).delete(story.id)
    content = build_moderated_content(factory)

    assert await content.load(_item(story.id)) is None
    await content.apply(_item(story.id), Verdict.ALLOW, now=datetime.now(UTC))
    assert await content.outcome(_item(story.id).ref) is None


async def test_tg839_an_expired_story_is_not_evaluated_nor_resolved(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    # TG-839: caducada abans de l'avaluació -> no es crida el servei i el veredicte
    # s'ignora
    story = await _story(factory, created_at=datetime.now(UTC) - timedelta(hours=25))
    content = build_moderated_content(factory)

    assert await content.load(_item(story.id)) is None
    await content.apply(_item(story.id), Verdict.ALLOW, now=datetime.now(UTC))
    assert await _status(factory, story.id) == "pending"


# --- apply i outcome ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("verdict", "expected"),
    [
        (Verdict.ALLOW, ModerationStatus.APPROVED),
        (Verdict.FLAGGED, ModerationStatus.IN_REVIEW),
    ],
)
async def test_tg839_the_verdict_is_written_and_told_to_the_author(
    factory: async_sessionmaker[AsyncSession],
    verdict: Verdict,
    expected: ModerationStatus,
) -> None:
    # TG-68 criteri 3: allow -> visible; flagged -> revisió humana, no visible
    story = await _story(factory)
    content = build_moderated_content(factory)

    await content.apply(_item(story.id), verdict, now=datetime.now(UTC))

    assert await _status(factory, story.id) == expected.value
    outcome = await content.outcome(_item(story.id).ref)
    assert outcome is not None
    assert (outcome.author_id, outcome.status) == (story.author.id, expected)
    # Ja resolta: el worker no la torna a avaluar
    assert await content.load(_item(story.id)) is None


async def test_tg839_apply_leaves_the_queue_to_the_worker(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    # Treure l'item és feina de complete() del worker (TG-81)
    story = await _story(factory)

    await build_moderated_content(factory).apply(
        _item(story.id), Verdict.ALLOW, now=datetime.now(UTC)
    )

    async with factory() as session:
        queued = (await session.execute(QUEUED, {"id": story.id})).all()
    assert [tuple(row) for row in queued] == [("story", 1)]


async def test_tg839_a_resolved_story_keeps_its_first_verdict(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    # Reintent sense duplicats: un segon veredicte no canvia el primer
    story = await _story(factory)
    content = build_moderated_content(factory)

    await content.apply(_item(story.id), Verdict.FLAGGED, now=datetime.now(UTC))
    await content.apply(_item(story.id), Verdict.ALLOW, now=datetime.now(UTC))

    assert await _status(factory, story.id) == "in_review"


async def test_tg839_a_pending_story_is_told_as_pending(
    factory: async_sessionmaker[AsyncSession],
) -> None:
    story = await _story(factory)

    outcome = await build_moderated_content(factory).outcome(_item(story.id).ref)

    assert outcome is not None
    assert outcome.status is ModerationStatus.PENDING


# --- Migració ------------------------------------------------------------------------

QUEUE_ROW = "0198a000-0000-7000-8000-000000083901"
INSERT_QUEUED_STORY = (
    "INSERT INTO moderation_queue (content_type, content_id)"
    f" VALUES ('story', '{QUEUE_ROW}') RETURNING id"
)
DELETE_QUEUED_STORY = (
    f"DELETE FROM moderation_queue WHERE content_id = '{QUEUE_ROW}' RETURNING id"
)
COUNT_QUEUED_STORY = (
    f"SELECT count(*) FROM moderation_queue WHERE content_id = '{QUEUE_ROW}'"
)


def _story_kind_revision() -> tuple[str, str]:
    """The revision that lets the queue take ``story`` and the one before it."""
    from alembic.script import ScriptDirectory

    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        source = Path(str(revision.module.__file__)).read_text(encoding="utf-8")
        if "ck_moderation_queue_content_type" in source and "'story'" in source:
            return str(revision.revision), str(revision.down_revision)
    raise AssertionError("no migration adds the story kind to the queue")


def test_tg839_the_migration_lets_the_queue_take_stories_and_undoes_it() -> None:
    config = _alembic_config()
    revision, previous = _story_kind_revision()
    command.upgrade(config, revision)
    try:
        asyncio.run(_fetch(INSERT_QUEUED_STORY))

        # The downgrade removes the queued stories before restoring the CHECK.
        command.downgrade(config, previous)

        assert asyncio.run(_fetch(COUNT_QUEUED_STORY)) == [(0,)]
        with pytest.raises(asyncpg.CheckViolationError):
            asyncio.run(_fetch(INSERT_QUEUED_STORY))
    finally:
        command.upgrade(config, "head")
        asyncio.run(_fetch(DELETE_QUEUED_STORY))

    asyncio.run(_fetch(INSERT_QUEUED_STORY))
    assert asyncio.run(_fetch(DELETE_QUEUED_STORY)) != []
