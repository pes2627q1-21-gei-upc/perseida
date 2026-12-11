"""Domain of the 24-hour event stories (TG-68, task TG-836).

The clock is always injected: every test uses the fixed instant ``NOW``.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError as PydanticValidationError

import app.domain.stories as stories_package
from app.domain.stories import (
    STORY_LIFETIME,
    STORY_NOT_FOUND,
    EventStory,
    StoryAuthor,
    StoryStatus,
)

NOW = datetime(2026, 12, 7, 21, 0, tzinfo=UTC)
TICK = timedelta(microseconds=1)
EVENT_ID = uuid.uuid7()
AUTHOR_ID = uuid.uuid7()
OTHER_ID = uuid.uuid7()
IMAGE_PATH = "stories/2026/12/foto.webp"


def _author() -> StoryAuthor:
    return StoryAuthor(id=AUTHOR_ID, name="Estel Observadora")


def _story(*, now: datetime = NOW, status: StoryStatus | None = None) -> EventStory:
    story = EventStory.create(
        event_id=EVENT_ID, author=_author(), image_path=IMAGE_PATH, now=now
    )
    if status is None:
        return story
    return story.model_copy(update={"status": status})


# --- Contracte públic ---


def test_tg68_public_api_is_exported_by_the_package() -> None:
    for name in (
        "STORY_LIFETIME",
        "STORY_NOT_FOUND",
        "EventStory",
        "StoryAuthor",
        "StoryStatus",
        "StoryRepository",
        "EventLookup",
        "StoryImageStore",
        "StoryCreateRateLimiter",
    ):
        assert name in stories_package.__all__
        assert hasattr(stories_package, name)


def test_tg68_error_code_and_lifetime_constants() -> None:
    assert STORY_NOT_FOUND == "STORY_NOT_FOUND"
    assert timedelta(hours=24) == STORY_LIFETIME


def test_tg68_story_status_values_are_stable() -> None:
    assert StoryStatus.PENDING.value == "pending"
    assert StoryStatus.APPROVED.value == "approved"
    assert StoryStatus.IN_REVIEW.value == "in_review"
    assert len(StoryStatus) == 3


# --- Creació ---


def test_tg68_create_sets_all_fields_and_starts_pending() -> None:
    author = _author()
    story = EventStory.create(
        event_id=EVENT_ID, author=author, image_path=IMAGE_PATH, now=NOW
    )

    assert story.event_id == EVENT_ID
    assert story.author == author
    assert story.author.name == "Estel Observadora"
    assert story.image_path == IMAGE_PATH
    assert story.created_at == NOW
    assert story.status is StoryStatus.PENDING


def test_tg68_create_expires_exactly_24_hours_after_now() -> None:
    story = _story()

    assert story.expires_at == NOW + timedelta(hours=24)
    assert story.expires_at - story.created_at == timedelta(hours=24)


def test_tg68_create_generates_a_distinct_uuid_v7_when_no_id_is_given() -> None:
    first = _story()
    second = _story()

    assert first.id.version == 7
    assert second.id.version == 7
    assert first.id != second.id


def test_tg68_create_keeps_the_given_id() -> None:
    story_id = uuid.uuid7()

    story = EventStory.create(
        id=story_id,
        event_id=EVENT_ID,
        author=_author(),
        image_path=IMAGE_PATH,
        now=NOW,
    )

    assert story.id == story_id


def test_tg68_create_rejects_a_naive_now() -> None:
    with pytest.raises(PydanticValidationError):
        EventStory.create(
            event_id=EVENT_ID,
            author=_author(),
            image_path=IMAGE_PATH,
            now=datetime(2026, 12, 7, 21, 0),  # naive on purpose
        )


def test_tg68_story_is_frozen() -> None:
    story = _story()

    with pytest.raises(PydanticValidationError):
        story.status = StoryStatus.APPROVED  # type: ignore[misc]


def test_tg68_story_author_is_frozen_and_name_is_optional() -> None:
    author = StoryAuthor(id=AUTHOR_ID, name=None)

    assert author.name is None
    with pytest.raises(PydanticValidationError):
        author.name = "Una altra"  # type: ignore[misc]


# --- Caducitat ---


def test_tg68_story_is_not_expired_just_before_24_hours() -> None:
    story = _story()

    assert story.is_expired(NOW + STORY_LIFETIME - TICK) is False


def test_tg68_story_is_expired_exactly_at_24_hours() -> None:
    story = _story()

    assert story.is_expired(NOW + STORY_LIFETIME) is True


def test_tg68_story_is_expired_after_24_hours() -> None:
    story = _story()

    assert story.is_expired(NOW + STORY_LIFETIME + TICK) is True


def test_tg68_story_is_not_expired_when_just_created() -> None:
    assert _story().is_expired(NOW) is False


@given(elapsed=st.timedeltas(min_value=timedelta(days=-2), max_value=timedelta(days=3)))
def test_tg68_is_expired_is_exactly_now_at_or_after_expires_at(
    elapsed: timedelta,
) -> None:
    story = _story()
    at = NOW + elapsed

    assert story.is_expired(at) is (elapsed >= STORY_LIFETIME)


# --- Visibilitat ---


def test_tg68_is_author_only_for_the_author() -> None:
    story = _story()

    assert story.is_author(AUTHOR_ID) is True
    assert story.is_author(OTHER_ID) is False


@pytest.mark.parametrize(
    ("status", "viewer_is_author", "expired", "visible"),
    [
        (StoryStatus.APPROVED, False, False, True),
        (StoryStatus.APPROVED, True, False, True),
        (StoryStatus.PENDING, False, False, False),
        (StoryStatus.PENDING, True, False, True),
        (StoryStatus.IN_REVIEW, False, False, False),
        (StoryStatus.IN_REVIEW, True, False, True),
        (StoryStatus.APPROVED, False, True, False),
        (StoryStatus.APPROVED, True, True, False),
        (StoryStatus.PENDING, False, True, False),
        (StoryStatus.PENDING, True, True, False),
        (StoryStatus.IN_REVIEW, False, True, False),
        (StoryStatus.IN_REVIEW, True, True, False),
    ],
)
def test_tg68_visibility_by_status_viewer_and_expiry(
    status: StoryStatus,
    viewer_is_author: bool,
    expired: bool,
    visible: bool,
) -> None:
    story = _story(status=status)
    viewer = AUTHOR_ID if viewer_is_author else OTHER_ID
    at = NOW + STORY_LIFETIME if expired else NOW + STORY_LIFETIME - TICK

    assert story.is_visible_to(viewer, at) is visible
