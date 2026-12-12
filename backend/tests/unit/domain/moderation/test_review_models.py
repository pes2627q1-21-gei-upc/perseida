"""Value objects of the human review of moderation (TG-812, task #845).

``ModeratedRef`` names one version of a content (what the listener and the
notifier are told since TG-812, instead of the item of the queue). ``ReviewItem``,
``ReviewCursor`` and ``ReviewPage`` are the queue of reviews (criterion 2) and
``ResolvedReview`` the result of a decision (criteria 3 and 6).
"""

import importlib
import uuid
from datetime import UTC, datetime
from typing import Any

import pydantic
import pytest

# The modules are imported, not the names: while they are missing, each test fails
# on its own instead of breaking the collection.
from app.domain.moderation import models
from app.domain.moderation.models import ContentKind, QueueItem
from app.domain.shared.moderation import ModerationStatus

NOW = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
CONTENT_ID = uuid.UUID("0190a3f1-c9d2-7845-8000-0000000000aa")
AUTHOR_ID = uuid.UUID("0190a3f1-c9d2-7845-8000-0000000000bb")


def _ref(**changes: Any) -> models.ModeratedRef:
    values: dict[str, Any] = {
        "kind": ContentKind.DIRECT_MESSAGE,
        "content_id": CONTENT_ID,
        "version": 3,
    }
    return models.ModeratedRef(**{**values, **changes})


def _review(**changes: Any) -> models.ReviewItem:
    values: dict[str, Any] = {
        "id": 12,
        "kind": ContentKind.POST,
        "content_id": CONTENT_ID,
        "version": 2,
        "text": "text sintetic en revisio",
        "category": "harassment",
        "author_id": AUTHOR_ID,
        "author_name": "Ada",
        "flagged_at": NOW,
        "is_edit": True,
    }
    return models.ReviewItem(**{**values, **changes})


# --- ModeratedRef ---------------------------------------------------------------


def test_tg812_ref_keeps_its_values() -> None:
    ref = _ref()

    assert ref.kind is ContentKind.DIRECT_MESSAGE
    assert ref.content_id == CONTENT_ID
    assert ref.version == 3


def test_tg812_ref_is_immutable() -> None:
    ref = _ref()

    with pytest.raises(pydantic.ValidationError):
        ref.version = 4  # type: ignore[misc]


@pytest.mark.parametrize("version", [0, -1])
def test_tg812_ref_rejects_a_version_below_one(version: int) -> None:
    with pytest.raises(pydantic.ValidationError):
        _ref(version=version)


def test_tg812_ref_accepts_version_one() -> None:
    assert _ref(version=1).version == 1


def test_tg812_two_refs_of_the_same_version_are_equal() -> None:
    first = _ref()
    second = _ref()

    assert first == second
    assert first != _ref(version=4)


def test_tg812_queue_item_ref_is_its_kind_id_and_version() -> None:
    item = QueueItem(
        id=9,
        kind=ContentKind.CHAT_MESSAGE,
        content_id=CONTENT_ID,
        version=5,
        attempts=2,
        next_attempt_at=NOW,
    )

    assert item.ref == models.ModeratedRef(
        kind=ContentKind.CHAT_MESSAGE, content_id=CONTENT_ID, version=5
    )
    assert type(item.ref) is models.ModeratedRef


# --- ReviewCursor -------------------------------------------------------------


def test_tg812_c2_review_cursor_keeps_its_values() -> None:
    position = models.ReviewCursor(flagged_at=NOW, id=41)

    assert position.flagged_at == NOW
    assert position.id == 41


def test_tg812_c2_review_cursor_rejects_a_naive_date() -> None:
    with pytest.raises(pydantic.ValidationError):
        models.ReviewCursor(flagged_at=NOW.replace(tzinfo=None), id=41)


def test_tg812_c2_review_cursor_is_immutable() -> None:
    position = models.ReviewCursor(flagged_at=NOW, id=41)

    with pytest.raises(pydantic.ValidationError):
        position.id = 42  # type: ignore[misc]


# --- ReviewItem and ReviewPage ------------------------------------------------


def test_tg812_c2_review_item_keeps_its_values() -> None:
    review = _review()

    assert review.model_dump() == {
        "id": 12,
        "kind": ContentKind.POST,
        "content_id": CONTENT_ID,
        "version": 2,
        "text": "text sintetic en revisio",
        "category": "harassment",
        "author_id": AUTHOR_ID,
        "author_name": "Ada",
        "flagged_at": NOW,
        "is_edit": True,
        "image_path": None,
    }


def test_tg812_c2_review_item_may_have_no_category_nor_author_name() -> None:
    review = _review(category=None, author_name=None, is_edit=False)

    assert review.category is None
    assert review.author_name is None
    assert review.is_edit is False


def test_tg812_c2_review_item_carries_optional_image_path() -> None:
    with_image = _review(is_edit=False, image_path="posts/abc.jpg")
    without_image = _review(is_edit=False, image_path=None)

    assert with_image.image_path == "posts/abc.jpg"
    assert without_image.image_path is None


@pytest.mark.parametrize("version", [0, -1])
def test_tg812_c2_review_item_rejects_a_version_below_one(version: int) -> None:
    with pytest.raises(pydantic.ValidationError):
        _review(version=version)


def test_tg812_c2_review_item_accepts_version_one() -> None:
    assert _review(version=1).version == 1


def test_tg812_c2_review_item_rejects_a_naive_flagged_at() -> None:
    with pytest.raises(pydantic.ValidationError):
        _review(flagged_at=NOW.replace(tzinfo=None))


def test_tg812_c2_review_item_is_immutable() -> None:
    review = _review()

    with pytest.raises(pydantic.ValidationError):
        review.text = "un altre"  # type: ignore[misc]


def test_tg812_c2_review_page_keeps_its_items_and_cursor() -> None:
    position = models.ReviewCursor(flagged_at=NOW, id=12)
    page = models.ReviewPage(items=[_review()], next_cursor=position)

    assert page.items == [_review()]
    assert page.next_cursor == position


def test_tg812_c2_review_page_may_be_the_last() -> None:
    page = models.ReviewPage(items=[], next_cursor=None)

    assert page.items == []
    assert page.next_cursor is None


# --- ResolvedReview -----------------------------------------------------------


def test_tg812_c3_resolved_review_keeps_its_ref_and_status() -> None:
    resolved = models.ResolvedReview(ref=_ref(), status=ModerationStatus.REJECTED)

    assert resolved.ref == _ref()
    assert resolved.status is ModerationStatus.REJECTED


def test_tg812_c3_resolved_review_is_immutable() -> None:
    resolved = models.ResolvedReview(ref=_ref(), status=ModerationStatus.APPROVED)

    with pytest.raises(pydantic.ValidationError):
        resolved.status = ModerationStatus.REJECTED  # type: ignore[misc]


# --- error codes --------------------------------------------------------------


def test_tg812_c6_the_code_of_a_missing_review_is_stable() -> None:
    # Imported here: while the module is missing only this test fails.
    errors = importlib.import_module("app.domain.moderation.errors")

    assert errors.MODERATION_REVIEW_NOT_FOUND == "MODERATION_REVIEW_NOT_FOUND"
