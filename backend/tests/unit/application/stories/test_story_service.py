"""Use cases of the 24-hour event stories (TG-68, task TG-838).

The clock is injected and fixed at ``NOW``, an instant far from the real one, so a
service that read the system clock instead would fail. The fakes share a journal to
check in which order the service touches the image and the row.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.shared.error_codes import (
    DATABASE_UNAVAILABLE,
    MEDIA_UNAVAILABLE,
    RATE_LIMITED,
)
from app.application.shared.errors import (
    ExternalServiceError,
    ForbiddenError,
    PayloadTooLargeError,
    RateLimitedError,
)
from app.application.stories.story_service import StoryService
from app.domain.shared.errors import NotFoundError, ValidationError
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE, INVALID_IMAGE
from app.domain.shared.moderation import ModerationStatus
from app.domain.stories import (
    STORY_LIFETIME,
    STORY_NOT_FOUND,
    EventStory,
    StoryAuthor,
)
from tests.fakes.stories import (
    FakeEventLookup,
    FakeStoryImageStore,
    FakeStoryRateLimiter,
    FakeStoryRepository,
)

# The Perseids peak of 2025: far from the real clock of the test run.
NOW = datetime(2025, 8, 12, 22, 0, tzinfo=UTC)
TICK = timedelta(microseconds=1)
EVENT_ID = uuid.uuid7()
MISSING_EVENT_ID = uuid.uuid7()
AUTHOR_ID = uuid.uuid7()
OTHER_ID = uuid.uuid7()
AUTHOR = StoryAuthor(id=AUTHOR_ID, name="Estel Observadora")
OTHER = StoryAuthor(id=OTHER_ID, name=None)
IMAGE = b"\xff\xd8 a photo of the sky"
LOGGER = "app.application.stories.story_service"
EVENT_NOT_FOUND = "EVENT_NOT_FOUND"
FORBIDDEN = "FORBIDDEN"


@pytest.fixture
def journal() -> list[str]:
    return []


@pytest.fixture
def stories(journal: list[str]) -> FakeStoryRepository:
    return FakeStoryRepository(journal=journal)


@pytest.fixture
def events() -> FakeEventLookup:
    return FakeEventLookup({EVENT_ID})


@pytest.fixture
def limiter() -> FakeStoryRateLimiter:
    return FakeStoryRateLimiter()


@pytest.fixture
def images(journal: list[str]) -> FakeStoryImageStore:
    return FakeStoryImageStore(journal=journal)


@pytest.fixture
def service(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    images: FakeStoryImageStore,
) -> StoryService:
    return StoryService(stories, events, limiter, images, now=lambda: NOW)


def _stored(
    *,
    author: StoryAuthor = AUTHOR,
    created_at: datetime = NOW - timedelta(hours=1),
    status: ModerationStatus = ModerationStatus.APPROVED,
) -> EventStory:
    story = EventStory.create(
        event_id=EVENT_ID,
        author=author,
        image_path=f"stories/{uuid.uuid7()}.jpg",
        now=created_at,
    )
    return story.model_copy(update={"status": status})


def _warnings(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [
        r for r in caplog.records if r.name == LOGGER and r.levelno == logging.WARNING
    ]


# --- create_story ---


async def test_tg68_create_story_saves_a_pending_story_that_lasts_24_hours(
    service: StoryService,
    stories: FakeStoryRepository,
    images: FakeStoryImageStore,
    limiter: FakeStoryRateLimiter,
) -> None:
    story = await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert story.event_id == EVENT_ID
    assert story.author == AUTHOR
    assert story.status is ModerationStatus.PENDING
    assert story.created_at == NOW
    assert story.expires_at == NOW + timedelta(hours=24)
    assert story.expires_at - story.created_at == STORY_LIFETIME
    assert images.saved == [story.image_path]
    assert images.files[story.image_path] == IMAGE
    assert stories.stories == {story.id: story}
    assert limiter.hits == [AUTHOR_ID]


async def test_tg68_create_story_saves_the_image_before_the_row(
    service: StoryService, journal: list[str]
) -> None:
    story = await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert journal == [
        f"image.save:{story.image_path}",
        f"story.create:{story.id}",
    ]


async def test_tg68_create_story_accepts_an_image_exactly_at_the_size_limit(
    service: StoryService, images: FakeStoryImageStore
) -> None:
    image = b"\0" * IMAGE_MAX_BYTES

    story = await service.create_story(EVENT_ID, AUTHOR, image)

    assert images.files[story.image_path] == image


async def test_tg68_create_story_refuses_an_image_one_byte_too_large_first(
    service: StoryService,
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    images: FakeStoryImageStore,
) -> None:
    with pytest.raises(PayloadTooLargeError) as caught:
        await service.create_story(EVENT_ID, AUTHOR, b"\0" * (IMAGE_MAX_BYTES + 1))

    assert caught.value.code == IMAGE_TOO_LARGE
    # Nothing else is asked or written.
    assert events.calls == []
    assert limiter.hits == []
    assert images.saved == []
    assert stories.stories == {}


async def test_tg68_create_story_refuses_a_too_large_image_even_for_a_missing_event(
    service: StoryService,
) -> None:
    with pytest.raises(PayloadTooLargeError) as caught:
        await service.create_story(
            MISSING_EVENT_ID, AUTHOR, b"\0" * (IMAGE_MAX_BYTES + 1)
        )

    assert caught.value.code == IMAGE_TOO_LARGE


async def test_tg68_create_story_for_a_missing_event_is_not_found_and_not_counted(
    service: StoryService,
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    images: FakeStoryImageStore,
) -> None:
    with pytest.raises(NotFoundError) as caught:
        await service.create_story(MISSING_EVENT_ID, AUTHOR, IMAGE)

    assert caught.value.code == EVENT_NOT_FOUND
    assert events.calls == [MISSING_EVENT_ID]
    assert limiter.hits == []
    assert images.saved == []
    assert stories.stories == {}


async def test_tg68_create_story_over_the_rate_limit_is_refused_without_an_image(
    service: StoryService,
    stories: FakeStoryRepository,
    limiter: FakeStoryRateLimiter,
    images: FakeStoryImageStore,
) -> None:
    limiter.allowed = False

    with pytest.raises(RateLimitedError) as caught:
        await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert caught.value.code == RATE_LIMITED
    assert limiter.hits == [AUTHOR_ID]
    assert images.saved == []
    assert stories.stories == {}


async def test_tg68_create_story_with_the_limiter_down_fails_open_with_a_warning(
    service: StoryService,
    stories: FakeStoryRepository,
    limiter: FakeStoryRateLimiter,
    caplog: pytest.LogCaptureFixture,
) -> None:
    limiter.fails = True

    with caplog.at_level(logging.WARNING, logger=LOGGER):
        story = await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert stories.stories == {story.id: story}
    assert limiter.hits == [AUTHOR_ID]
    assert len(_warnings(caplog)) == 1


async def test_tg68_create_story_propagates_an_invalid_image(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
) -> None:
    images = FakeStoryImageStore(invalid=True)
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)

    with pytest.raises(ValidationError) as caught:
        await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert caught.value.code == INVALID_IMAGE
    assert stories.stories == {}


async def test_tg68_create_story_removes_the_image_when_the_row_cannot_be_saved(
    service: StoryService,
    stories: FakeStoryRepository,
    images: FakeStoryImageStore,
    journal: list[str],
) -> None:
    failure = ExternalServiceError(DATABASE_UNAVAILABLE)
    stories.create_error = failure

    with pytest.raises(ExternalServiceError) as caught:
        await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert caught.value is failure
    [path] = images.saved
    assert images.deleted == [path]
    assert images.files == {}
    assert stories.stories == {}
    assert journal[-1] == f"image.delete:{path}"


async def test_tg68_create_story_keeps_the_original_error_if_the_image_cannot_go(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    journal: list[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    images = FakeStoryImageStore(fails_delete=True, journal=journal)
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)
    failure = RuntimeError("the row could not be written")
    stories.create_error = failure

    with (
        caplog.at_level(logging.WARNING, logger=LOGGER),
        pytest.raises(RuntimeError) as caught,
    ):
        await service.create_story(EVENT_ID, AUTHOR, IMAGE)

    assert caught.value is failure
    [path] = images.saved
    assert f"image.delete:{path}" in journal
    assert len(_warnings(caplog)) == 1


# --- list_stories ---


async def test_tg68_list_stories_asks_the_repository_with_the_injected_clock(
    service: StoryService, stories: FakeStoryRepository
) -> None:
    mine_pending = _stored(status=ModerationStatus.PENDING)
    others_approved = _stored(author=OTHER, created_at=NOW - timedelta(minutes=5))
    others_pending = _stored(author=OTHER, status=ModerationStatus.PENDING)
    expired = _stored(created_at=NOW - STORY_LIFETIME)
    for story in (mine_pending, others_approved, others_pending, expired):
        stories.stories[story.id] = story

    listed = await service.list_stories(EVENT_ID, AUTHOR_ID)

    assert stories.list_visible_calls == [(EVENT_ID, AUTHOR_ID, NOW)]
    assert listed == [others_approved, mine_pending]


async def test_tg68_list_stories_of_an_event_without_stories_is_empty(
    service: StoryService,
) -> None:
    assert await service.list_stories(EVENT_ID, AUTHOR_ID) == []


async def test_tg68_list_stories_of_a_missing_event_is_not_found(
    service: StoryService, stories: FakeStoryRepository, events: FakeEventLookup
) -> None:
    with pytest.raises(NotFoundError) as caught:
        await service.list_stories(MISSING_EVENT_ID, AUTHOR_ID)

    assert caught.value.code == EVENT_NOT_FOUND
    assert events.calls == [MISSING_EVENT_ID]
    assert stories.list_visible_calls == []


# --- delete_story ---


async def test_tg68_delete_story_removes_the_image_and_then_the_row(
    service: StoryService,
    stories: FakeStoryRepository,
    images: FakeStoryImageStore,
    journal: list[str],
) -> None:
    story = _stored()
    stories.stories[story.id] = story

    await service.delete_story(story.id, AUTHOR_ID)

    assert stories.stories == {}
    assert images.deleted == [story.image_path]
    assert journal == [
        f"image.delete:{story.image_path}",
        f"story.delete:{story.id}",
    ]


async def test_tg68_delete_story_works_while_still_pending_moderation(
    service: StoryService, stories: FakeStoryRepository
) -> None:
    story = _stored(status=ModerationStatus.PENDING)
    stories.stories[story.id] = story

    await service.delete_story(story.id, AUTHOR_ID)

    assert stories.stories == {}


async def test_tg68_delete_story_one_instant_before_it_expires_is_allowed(
    service: StoryService, stories: FakeStoryRepository
) -> None:
    story = _stored(created_at=NOW - STORY_LIFETIME + TICK)
    stories.stories[story.id] = story

    await service.delete_story(story.id, AUTHOR_ID)

    assert stories.stories == {}


async def test_tg68_delete_story_that_does_not_exist_is_not_found(
    service: StoryService, images: FakeStoryImageStore, journal: list[str]
) -> None:
    with pytest.raises(NotFoundError) as caught:
        await service.delete_story(uuid.uuid7(), AUTHOR_ID)

    assert caught.value.code == STORY_NOT_FOUND
    assert journal == []


async def test_tg68_delete_story_already_expired_is_not_found(
    service: StoryService, stories: FakeStoryRepository, journal: list[str]
) -> None:
    # Exactly at its expiry instant the story is gone for everybody.
    story = _stored(created_at=NOW - STORY_LIFETIME)
    stories.stories[story.id] = story

    with pytest.raises(NotFoundError) as caught:
        await service.delete_story(story.id, AUTHOR_ID)

    assert caught.value.code == STORY_NOT_FOUND
    assert stories.stories == {story.id: story}
    assert journal == []


async def test_tg68_delete_an_expired_story_of_someone_else_is_not_found(
    service: StoryService, stories: FakeStoryRepository
) -> None:
    story = _stored(author=OTHER, created_at=NOW - STORY_LIFETIME)
    stories.stories[story.id] = story

    with pytest.raises(NotFoundError) as caught:
        await service.delete_story(story.id, AUTHOR_ID)

    assert caught.value.code == STORY_NOT_FOUND


async def test_tg68_delete_story_of_someone_else_is_forbidden(
    service: StoryService, stories: FakeStoryRepository, journal: list[str]
) -> None:
    story = _stored(author=OTHER)
    stories.stories[story.id] = story

    with pytest.raises(ForbiddenError) as caught:
        await service.delete_story(story.id, AUTHOR_ID)

    assert caught.value.code == FORBIDDEN
    assert stories.stories == {story.id: story}
    assert journal == []


async def test_tg68_delete_story_keeps_the_row_if_the_image_cannot_be_removed(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    journal: list[str],
) -> None:
    images = FakeStoryImageStore(fails_delete=True, journal=journal)
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)
    story = _stored()
    stories.stories[story.id] = story

    with pytest.raises(ExternalServiceError) as caught:
        await service.delete_story(story.id, AUTHOR_ID)

    assert caught.value.code == MEDIA_UNAVAILABLE
    assert stories.stories == {story.id: story}
    assert journal == [f"image.delete:{story.image_path}"]


# --- purge_expired (TG-840) ---


def _infos(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.name == LOGGER and r.levelno == logging.INFO]


async def test_tg840_purge_removes_the_expired_stories_and_their_images(
    service: StoryService,
    stories: FakeStoryRepository,
    images: FakeStoryImageStore,
) -> None:
    expired = _stored(created_at=NOW - STORY_LIFETIME - timedelta(hours=1))
    alive = _stored(created_at=NOW - timedelta(hours=1))
    stories.stories = {expired.id: expired, alive.id: alive}

    purged = await service.purge_expired()

    assert purged == 1
    assert stories.stories == {alive.id: alive}
    assert images.deleted == [expired.image_path]


async def test_tg840_purge_uses_the_injected_clock_and_its_exact_expiry(
    service: StoryService,
    stories: FakeStoryRepository,
    images: FakeStoryImageStore,
) -> None:
    # Expires exactly at NOW (gone); the other one tick later (kept).
    at_expiry = _stored(created_at=NOW - STORY_LIFETIME)
    one_tick_left = _stored(created_at=NOW - STORY_LIFETIME + TICK)
    stories.stories = {at_expiry.id: at_expiry, one_tick_left.id: one_tick_left}

    purged = await service.purge_expired()

    assert purged == 1
    assert stories.stories == {one_tick_left.id: one_tick_left}
    assert images.deleted == [at_expiry.image_path]


@pytest.mark.parametrize("status", list(ModerationStatus))
async def test_tg840_purge_removes_expired_stories_whatever_their_status(
    service: StoryService,
    stories: FakeStoryRepository,
    images: FakeStoryImageStore,
    status: ModerationStatus,
) -> None:
    story = _stored(created_at=NOW - STORY_LIFETIME, status=status)
    stories.stories = {story.id: story}

    assert await service.purge_expired() == 1
    assert stories.stories == {}
    assert images.deleted == [story.image_path]


async def test_tg840_purge_removes_the_image_before_the_row(
    service: StoryService, stories: FakeStoryRepository, journal: list[str]
) -> None:
    story = _stored(created_at=NOW - STORY_LIFETIME)
    stories.stories = {story.id: story}

    await service.purge_expired()

    assert journal == [f"image.delete:{story.image_path}", f"story.delete:{story.id}"]


async def test_tg840_purge_with_nothing_expired_deletes_nothing(
    service: StoryService, stories: FakeStoryRepository, journal: list[str]
) -> None:
    alive = _stored(created_at=NOW - timedelta(hours=23))
    stories.stories = {alive.id: alive}

    assert await service.purge_expired() == 0
    assert stories.stories == {alive.id: alive}
    assert journal == []


async def test_tg840_a_second_purge_deletes_nothing(
    service: StoryService, stories: FakeStoryRepository, journal: list[str]
) -> None:
    for _ in range(3):
        story = _stored(created_at=NOW - STORY_LIFETIME - timedelta(minutes=5))
        stories.stories[story.id] = story

    first = await service.purge_expired()
    journal.clear()
    second = await service.purge_expired()

    assert (first, second) == (3, 0)
    assert journal == []


async def test_tg840_purge_keeps_a_story_whose_image_cannot_be_removed(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    journal: list[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    stuck = _stored(created_at=NOW - STORY_LIFETIME - timedelta(hours=2))
    others = [_stored(created_at=NOW - STORY_LIFETIME) for _ in range(2)]
    stories.stories = {s.id: s for s in [stuck, *others]}
    images = FakeStoryImageStore(fails_delete_for={stuck.image_path}, journal=journal)
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)

    with caplog.at_level(logging.INFO, logger=LOGGER):
        purged = await service.purge_expired()

    # The row stays so the next run retries it; the rest are purged anyway.
    assert purged == 2
    assert stories.stories == {stuck.id: stuck}
    assert sorted(images.deleted) == sorted(s.image_path for s in others)
    assert f"story.delete:{stuck.id}" not in journal
    assert len(_warnings(caplog)) == 1


async def test_tg68_purge_works_in_batches_until_nothing_is_left(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    images: FakeStoryImageStore,
) -> None:
    expired = [_stored(created_at=NOW - STORY_LIFETIME) for _ in range(5)]
    stories.stories = {s.id: s for s in expired}
    service = StoryService(
        stories, events, limiter, images, now=lambda: NOW, purge_batch_size=2
    )

    purged = await service.purge_expired()

    assert purged == 5
    assert stories.stories == {}
    assert [limit for _, limit, _ in stories.list_expired_calls] == [2, 2, 2]
    ids = sorted(s.id for s in expired)
    assert [after for _, _, after in stories.list_expired_calls] == [
        None,
        ids[1],
        ids[3],
    ]


async def test_tg68_purge_does_not_ask_again_after_a_short_batch(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    images: FakeStoryImageStore,
) -> None:
    story = _stored(created_at=NOW - STORY_LIFETIME)
    stories.stories = {story.id: story}
    service = StoryService(
        stories, events, limiter, images, now=lambda: NOW, purge_batch_size=2
    )

    await service.purge_expired()

    assert len(stories.list_expired_calls) == 1


async def test_tg68_purge_stuck_stories_do_not_block_the_next_batches(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    journal: list[str],
) -> None:
    # The first ones by id cannot lose their image; with batches of 1 the purge
    # must still reach the rest, and must end (no endless retry of the stuck ones).
    stuck = [_stored(created_at=NOW - STORY_LIFETIME) for _ in range(2)]
    others = [_stored(created_at=NOW - STORY_LIFETIME) for _ in range(2)]
    stories.stories = {s.id: s for s in [*stuck, *others]}
    images = FakeStoryImageStore(
        fails_delete_for={s.image_path for s in stuck}, journal=journal
    )
    service = StoryService(
        stories, events, limiter, images, now=lambda: NOW, purge_batch_size=1
    )

    purged = await service.purge_expired()

    assert purged == 2
    assert set(stories.stories) == {s.id for s in stuck}


async def test_tg840_purge_logs_how_many_stories_it_removed(
    service: StoryService,
    stories: FakeStoryRepository,
    caplog: pytest.LogCaptureFixture,
) -> None:
    for _ in range(2):
        story = _stored(created_at=NOW - STORY_LIFETIME)
        stories.stories[story.id] = story

    with caplog.at_level(logging.INFO, logger=LOGGER):
        await service.purge_expired()

    [record] = _infos(caplog)
    assert "2" in record.getMessage()


async def test_tg840_purge_logs_no_ids_image_paths_or_names(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    caplog: pytest.LogCaptureFixture,
) -> None:
    stuck = _stored(created_at=NOW - STORY_LIFETIME)
    purged = _stored(created_at=NOW - STORY_LIFETIME)
    stories.stories = {stuck.id: stuck, purged.id: purged}
    images = FakeStoryImageStore(fails_delete_for={stuck.image_path})
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)

    with caplog.at_level(logging.DEBUG, logger=LOGGER):
        await service.purge_expired()

    assert _infos(caplog)
    assert _warnings(caplog)
    secrets = [AUTHOR.name or ""]
    for story in (stuck, purged):
        secrets += [str(story.id), story.image_path, str(story.event_id)]
        secrets += [str(story.author.id)]
    logged = caplog.text
    for secret in secrets:
        assert secret not in logged


# --- purge_expired: orphan image files (TG-843) ---

ORPHAN_GRACE = timedelta(hours=1)
ORPHAN_CUTOFF = NOW - STORY_LIFETIME - ORPHAN_GRACE


def _orphan_path() -> str:
    return f"stories/{uuid.uuid7()}.jpg"


async def test_tg843_purge_deletes_a_file_without_a_row_older_than_the_cutoff(
    service: StoryService, stories: FakeStoryRepository, images: FakeStoryImageStore
) -> None:
    orphan = _orphan_path()
    images.add_file(orphan, ORPHAN_CUTOFF - timedelta(minutes=1))

    await service.purge_expired()

    assert images.deleted == [orphan]
    assert orphan not in images.files


async def test_tg843_purge_lists_the_files_older_than_now_minus_lifetime_and_grace(
    service: StoryService, images: FakeStoryImageStore
) -> None:
    await service.purge_expired()

    assert images.list_older_than_calls == [NOW - timedelta(hours=25)]


async def test_tg843_purge_keeps_a_candidate_that_still_has_a_row(
    service: StoryService, stories: FakeStoryRepository, images: FakeStoryImageStore
) -> None:
    # A row not expired yet whose file is old (clock skew): never touch it.
    kept = _stored(created_at=NOW - timedelta(hours=1))
    images.add_file(kept.image_path, NOW - timedelta(days=3))
    stories.stories = {kept.id: kept}

    await service.purge_expired()

    assert images.deleted == []
    assert kept.image_path in images.files
    assert stories.existing_image_paths_calls == [[kept.image_path]]


async def test_tg843_purge_keeps_a_file_inside_the_one_hour_grace(
    service: StoryService, images: FakeStoryImageStore
) -> None:
    # 24 h 30 min old: past its lifetime but inside the margin; it may be a story
    # being published, whose row is not written yet.
    young = _orphan_path()
    images.add_file(young, NOW - STORY_LIFETIME - timedelta(minutes=30))

    await service.purge_expired()

    assert images.deleted == []
    assert young in images.files


async def test_tg843_purge_deletes_a_file_just_past_the_grace(
    service: StoryService, images: FakeStoryImageStore
) -> None:
    old = _orphan_path()
    images.add_file(old, NOW - STORY_LIFETIME - ORPHAN_GRACE - timedelta(minutes=1))

    await service.purge_expired()

    assert images.deleted == [old]


async def test_tg843_purge_keeps_a_file_exactly_at_the_cutoff(
    service: StoryService, images: FakeStoryImageStore
) -> None:
    edge = _orphan_path()
    images.add_file(edge, ORPHAN_CUTOFF)

    await service.purge_expired()

    assert images.deleted == []


async def test_tg843_purge_deletes_only_the_orphans_among_mixed_files(
    service: StoryService, stories: FakeStoryRepository, images: FakeStoryImageStore
) -> None:
    old = NOW - timedelta(days=2)
    with_row = _stored(created_at=NOW - timedelta(hours=2))
    images.add_file(with_row.image_path, old)
    stories.stories = {with_row.id: with_row}
    orphans = sorted(_orphan_path() for _ in range(3))
    for path in orphans:
        images.add_file(path, old)
    recent = _orphan_path()
    images.add_file(recent, NOW - timedelta(minutes=5))

    await service.purge_expired()

    assert sorted(images.deleted) == orphans
    assert set(images.files) == {with_row.image_path, recent}


async def test_tg843_purge_does_not_ask_the_rows_when_there_are_no_candidates(
    service: StoryService, stories: FakeStoryRepository, images: FakeStoryImageStore
) -> None:
    images.add_file(_orphan_path(), NOW)

    await service.purge_expired()

    assert stories.existing_image_paths_calls == []
    assert images.deleted == []


async def test_tg843_purge_checks_the_candidates_in_batches_of_500(
    service: StoryService, stories: FakeStoryRepository, images: FakeStoryImageStore
) -> None:
    paths = sorted(_orphan_path() for _ in range(1200))
    for path in paths:
        images.add_file(path, NOW - timedelta(days=2))

    await service.purge_expired()

    assert [len(call) for call in stories.existing_image_paths_calls] == [500, 500, 200]
    assert sorted(images.deleted) == paths


async def test_tg843_one_orphan_that_cannot_be_deleted_does_not_stop_the_others(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    caplog: pytest.LogCaptureFixture,
) -> None:
    first, stuck, last = sorted(_orphan_path() for _ in range(3))
    images = FakeStoryImageStore(fails_delete_for={stuck})
    for path in (first, stuck, last):
        images.add_file(path, NOW - timedelta(days=2))
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)

    with caplog.at_level(logging.DEBUG, logger=LOGGER):
        await service.purge_expired()

    assert images.deleted == [first, last]
    assert stuck in images.files
    [warning] = _warnings(caplog)
    assert MEDIA_UNAVAILABLE in warning.getMessage()
    for path in (first, stuck, last):
        assert path not in caplog.text
        assert path.removeprefix("stories/").removesuffix(".jpg") not in caplog.text


async def test_tg843_a_failure_listing_the_files_does_not_fail_the_purge(
    stories: FakeStoryRepository,
    events: FakeEventLookup,
    limiter: FakeStoryRateLimiter,
    caplog: pytest.LogCaptureFixture,
) -> None:
    expired = _stored(created_at=NOW - STORY_LIFETIME - timedelta(hours=2))
    stories.stories = {expired.id: expired}
    images = FakeStoryImageStore(fails_list=True)
    service = StoryService(stories, events, limiter, images, now=lambda: NOW)

    with caplog.at_level(logging.DEBUG, logger=LOGGER):
        purged = await service.purge_expired()

    assert purged == 1
    assert stories.stories == {}
    assert images.deleted == [expired.image_path]
    assert stories.existing_image_paths_calls == []
    [warning] = _warnings(caplog)
    assert MEDIA_UNAVAILABLE in warning.getMessage()


async def test_tg843_the_return_value_counts_only_the_purged_rows(
    service: StoryService, stories: FakeStoryRepository, images: FakeStoryImageStore
) -> None:
    expired = _stored(created_at=NOW - STORY_LIFETIME - timedelta(hours=2))
    stories.stories = {expired.id: expired}
    for _ in range(3):
        images.add_file(_orphan_path(), NOW - timedelta(days=2))

    purged = await service.purge_expired()

    assert purged == 1
    assert len(images.deleted) == 4


async def test_tg843_purge_logs_how_many_orphan_files_it_removed_without_paths(
    service: StoryService,
    images: FakeStoryImageStore,
    caplog: pytest.LogCaptureFixture,
) -> None:
    orphans = [_orphan_path() for _ in range(2)]
    for path in orphans:
        images.add_file(path, NOW - timedelta(days=2))

    with caplog.at_level(logging.DEBUG, logger=LOGGER):
        await service.purge_expired()

    messages = [r.getMessage() for r in _infos(caplog)]
    assert "Deleted 2 orphan story images" in messages
    for path in orphans:
        assert path not in caplog.text


async def test_tg843_purge_without_orphans_logs_no_orphan_line(
    service: StoryService, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger=LOGGER):
        await service.purge_expired()

    assert not any("orphan" in r.getMessage() for r in _infos(caplog))
