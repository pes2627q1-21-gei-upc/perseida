"""Use cases of the human review of moderation (TG-812, task #845).

``ModerationReviewService`` lists the queue of reviews (criterion 2: oldest first,
filter by kind, opaque cursor, limit cut to 1-50) and resolves a review (criteria
3, 6 and 7): ``ModerationReviews.resolve`` writes the decision in one transaction;
then, best effort, an approved content is told to the ``ApprovedContentListener``
(the one of the worker) and the author always to the ``ModerationStatusNotifier``.
A conflict or a missing review goes through and nobody is told. The log names the
review, the kind, the content, the decision and the moderator; never a text.
"""

import importlib
import logging
import re
import uuid
from datetime import UTC, datetime
from types import ModuleType
from typing import Any

import pytest

from app.application.shared import cursor
from app.application.shared.errors import ExternalServiceError

# The modules are imported, not the new names: while they are missing, each test
# fails on its own instead of breaking the collection.
from app.domain.moderation import models
from app.domain.moderation.models import ContentKind
from app.domain.shared.errors import ConflictError, NotFoundError, ValidationError
from app.domain.shared.moderation import (
    MODERATION_REVIEW_CONFLICT,
    ModerationStatus,
    ReviewDecision,
)
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeModerationReviews,
    FakeModerationStatusNotifier,
)

NOW = datetime(2026, 12, 8, 11, 0, tzinfo=UTC)
FLAGGED_AT = datetime(2026, 12, 8, 9, 15, 30, tzinfo=UTC)
TEXT = "un text sintetic que no ha de sortir mai als logs"
MODERATOR_ID = uuid.UUID("0190a3f1-c9d2-7845-8000-00000000000a")
AUTHOR_ID = uuid.UUID("0190a3f1-c9d2-7845-8000-00000000000b")
CONTENT_ID = uuid.UUID("0190a3f1-c9d2-7845-8000-00000000000c")
REVIEW_ID = 4_294_967_311
INVALID_CURSOR = "INVALID_CURSOR"
NOT_FOUND = "MODERATION_REVIEW_NOT_FOUND"
LOGGER = "app.application.moderation.review_service"


def _module() -> ModuleType:
    return importlib.import_module("app.application.moderation.review_service")


class Clock:
    def __init__(self) -> None:
        self.calls = 0

    def __call__(self) -> datetime:
        self.calls += 1
        return NOW


def _review(review_id: int, kind: ContentKind = ContentKind.POST) -> Any:
    return models.ReviewItem(
        id=review_id,
        kind=kind,
        content_id=uuid.uuid7(),
        version=1,
        text=TEXT,
        category="harassment",
        author_id=AUTHOR_ID,
        author_name="Ada",
        flagged_at=FLAGGED_AT,
        is_edit=False,
    )


def _ref(kind: ContentKind = ContentKind.CHAT_MESSAGE) -> Any:
    return models.ModeratedRef(kind=kind, content_id=CONTENT_ID, version=2)


class Setup:
    """The service over in-memory fakes that share one log of calls."""

    def __init__(self, next_page: Any = None) -> None:
        self.log: list[str] = []
        self.clock = Clock()
        if next_page is None:
            next_page = models.ReviewPage(items=[], next_cursor=None)
        self.reviews = FakeModerationReviews(next_page, self.log)
        self.listener = FakeApprovedContentListener(self.log)
        self.notifier = FakeModerationStatusNotifier(self.log)

    def service(self) -> Any:
        return _module().ModerationReviewService(
            self.reviews, self.listener, self.notifier, now=self.clock
        )

    def resolves(self, status: ModerationStatus, kind: ContentKind) -> Any:
        resolved = models.ResolvedReview(ref=_ref(kind), status=status)
        self.reviews.outcomes[REVIEW_ID] = resolved
        return resolved


# --- list_reviews (criterion 2) -------------------------------------------------


async def test_tg812_c2_list_defaults_to_every_kind_from_the_start_twenty() -> None:
    setup = Setup()

    await setup.service().list_reviews()

    assert setup.reviews.page_calls == [(None, None, 20)]


async def test_tg812_c2_list_returns_the_items_of_the_port_as_they_are() -> None:
    items = [_review(3), _review(7, ContentKind.DIRECT_MESSAGE)]
    setup = Setup(models.ReviewPage(items=items, next_cursor=None))

    page = await setup.service().list_reviews()

    assert page.items == items
    assert page.next_cursor is None


async def test_tg812_c2_list_encodes_the_next_position_as_an_opaque_cursor() -> None:
    position = models.ReviewCursor(flagged_at=FLAGGED_AT, id=REVIEW_ID)
    setup = Setup(models.ReviewPage(items=[_review(REVIEW_ID)], next_cursor=position))

    page = await setup.service().list_reviews()

    assert page.next_cursor == cursor.encode_int_cursor(FLAGGED_AT, REVIEW_ID)


async def test_tg812_c2_list_passes_the_kind_and_the_decoded_cursor_to_the_port() -> (
    None
):
    setup = Setup()

    await setup.service().list_reviews(
        content_type=ContentKind.CHAT_MESSAGE,
        cursor=cursor.encode_int_cursor(FLAGGED_AT, 41),
        limit=7,
    )

    assert setup.reviews.page_calls == [
        (
            ContentKind.CHAT_MESSAGE,
            models.ReviewCursor(flagged_at=FLAGGED_AT, id=41),
            7,
        )
    ]


async def test_tg812_c2_the_next_cursor_takes_to_the_next_page() -> None:
    position = models.ReviewCursor(flagged_at=FLAGGED_AT, id=REVIEW_ID)
    setup = Setup(models.ReviewPage(items=[_review(REVIEW_ID)], next_cursor=position))
    service = setup.service()

    first = await service.list_reviews(content_type=ContentKind.POST, limit=1)
    await service.list_reviews(
        content_type=ContentKind.POST, cursor=first.next_cursor, limit=1
    )

    assert setup.reviews.page_calls == [
        (ContentKind.POST, None, 1),
        (ContentKind.POST, position, 1),
    ]


@pytest.mark.parametrize(
    ("asked", "passed"),
    [(-5, 1), (0, 1), (1, 1), (20, 20), (50, 50), (51, 50), (99, 50)],
)
async def test_tg812_c2_the_limit_is_cut_to_one_to_fifty(
    asked: int, passed: int
) -> None:
    setup = Setup()

    await setup.service().list_reviews(limit=asked)

    assert setup.reviews.page_calls == [(None, None, passed)]


def _invalid_cursor(case: str) -> str:
    if case == "garbage":
        return "cursor-corrupte-invalid"
    if case == "uuid-cursor":
        return cursor.encode_cursor(FLAGGED_AT, uuid.uuid7())
    return cursor.encode_int_cursor(FLAGGED_AT, 41) + "x"


@pytest.mark.parametrize("case", ["garbage", "uuid-cursor", "tampered"])
async def test_tg812_c2_an_invalid_cursor_is_rejected_before_the_port(
    case: str,
) -> None:
    setup = Setup()

    with pytest.raises(ValidationError) as caught:
        await setup.service().list_reviews(cursor=_invalid_cursor(case))

    assert caught.value.code == INVALID_CURSOR
    assert setup.reviews.page_calls == []


# --- resolve (criteria 3, 6 and 7) -------------------------------------------


@pytest.mark.parametrize("kind", list(ContentKind))
async def test_tg812_c3_approving_tells_the_listener_and_then_the_author(
    kind: ContentKind,
) -> None:
    setup = Setup()
    resolved = setup.resolves(ModerationStatus.APPROVED, kind)

    result = await setup.service().resolve(
        REVIEW_ID, ReviewDecision.APPROVE, MODERATOR_ID
    )

    assert result == resolved
    assert setup.reviews.resolve_calls == [
        (REVIEW_ID, ReviewDecision.APPROVE, MODERATOR_ID, NOW)
    ]
    assert setup.listener.refs == [resolved.ref]
    assert setup.notifier.refs == [resolved.ref]
    assert setup.log == [
        f"resolve:{REVIEW_ID}",
        f"approved:{CONTENT_ID}",
        f"resolved:{CONTENT_ID}",
    ]


@pytest.mark.parametrize("kind", list(ContentKind))
async def test_tg812_c3_rejecting_tells_only_the_author(kind: ContentKind) -> None:
    setup = Setup()
    resolved = setup.resolves(ModerationStatus.REJECTED, kind)

    result = await setup.service().resolve(
        REVIEW_ID, ReviewDecision.REJECT, MODERATOR_ID
    )

    assert result == resolved
    assert setup.reviews.resolve_calls == [
        (REVIEW_ID, ReviewDecision.REJECT, MODERATOR_ID, NOW)
    ]
    assert setup.listener.refs == []
    assert setup.notifier.refs == [resolved.ref]
    assert setup.log == [f"resolve:{REVIEW_ID}", f"resolved:{CONTENT_ID}"]


async def test_tg812_c7_the_time_of_the_decision_is_taken_once_from_the_clock() -> None:
    setup = Setup()
    setup.resolves(ModerationStatus.APPROVED, ContentKind.POST)

    await setup.service().resolve(REVIEW_ID, ReviewDecision.APPROVE, MODERATOR_ID)

    assert setup.clock.calls == 1
    assert setup.reviews.resolve_calls[0][3] == NOW


def _refused(case: str) -> Exception:
    if case == "conflict":
        return ConflictError(MODERATION_REVIEW_CONFLICT, "already resolved")
    return NotFoundError(NOT_FOUND, f"Review {REVIEW_ID} does not exist")


@pytest.mark.parametrize("case", ["conflict", "not-found"])
@pytest.mark.parametrize("decision", list(ReviewDecision))
async def test_tg812_c6_a_refused_resolution_goes_through_and_tells_nobody(
    case: str, decision: ReviewDecision
) -> None:
    setup = Setup()
    error = _refused(case)
    setup.reviews.outcomes[REVIEW_ID] = error

    with pytest.raises(type(error)) as caught:
        await setup.service().resolve(REVIEW_ID, decision, MODERATOR_ID)

    assert caught.value is error
    assert setup.listener.refs == []
    assert setup.notifier.refs == []
    assert setup.log == [f"resolve:{REVIEW_ID}"]


class _UnexpectedError(Exception):
    pass


def _failure(case: str) -> Exception:
    if case == "content-in-message":
        return _UnexpectedError(f"no s'ha pogut difondre: {TEXT}")
    if case == "external":
        return ExternalServiceError("PUBSUB_UNAVAILABLE")
    return _UnexpectedError()


FAILURES = ["content-in-message", "external", "unexpected"]


def _assert_no_content_nor_trace_logged(caplog: pytest.LogCaptureFixture) -> None:
    logged = caplog.text + "".join(r.getMessage() for r in caplog.records)
    assert TEXT not in logged
    assert "no s'ha pogut difondre" not in logged
    assert all(r.exc_info is None and r.exc_text is None for r in caplog.records)
    assert "Traceback" not in caplog.text


def _warnings_naming(caplog: pytest.LogCaptureFixture, error: Exception) -> list[str]:
    return [
        r.getMessage()
        for r in caplog.records
        if r.levelno >= logging.WARNING and type(error).__name__ in r.getMessage()
    ]


@pytest.mark.parametrize("case", FAILURES)
async def test_tg812_c3_a_failing_listener_does_not_undo_the_resolution(
    case: str, caplog: pytest.LogCaptureFixture
) -> None:
    setup = Setup()
    resolved = setup.resolves(ModerationStatus.APPROVED, ContentKind.CHAT_MESSAGE)
    error = _failure(case)
    setup.listener.error = error

    with caplog.at_level(logging.DEBUG):
        result = await setup.service().resolve(
            REVIEW_ID, ReviewDecision.APPROVE, MODERATOR_ID
        )

    assert result == resolved
    assert setup.notifier.refs == [resolved.ref]
    notices = _warnings_naming(caplog, error)
    assert len(notices) == 1
    assert str(CONTENT_ID) in notices[0]
    assert ContentKind.CHAT_MESSAGE.value in notices[0]
    _assert_no_content_nor_trace_logged(caplog)


@pytest.mark.parametrize("decision", list(ReviewDecision))
@pytest.mark.parametrize("case", FAILURES)
async def test_tg812_c3_a_failing_notifier_does_not_undo_the_resolution(
    case: str, decision: ReviewDecision, caplog: pytest.LogCaptureFixture
) -> None:
    setup = Setup()
    status = (
        ModerationStatus.APPROVED
        if decision is ReviewDecision.APPROVE
        else ModerationStatus.REJECTED
    )
    resolved = setup.resolves(status, ContentKind.DIRECT_MESSAGE)
    error = _failure(case)
    setup.notifier.error = error

    with caplog.at_level(logging.DEBUG):
        result = await setup.service().resolve(REVIEW_ID, decision, MODERATOR_ID)

    assert result == resolved
    expected_listened = [resolved.ref] if decision is ReviewDecision.APPROVE else []
    assert setup.listener.refs == expected_listened
    notices = _warnings_naming(caplog, error)
    assert len(notices) == 1
    assert str(CONTENT_ID) in notices[0]
    assert ContentKind.DIRECT_MESSAGE.value in notices[0]
    _assert_no_content_nor_trace_logged(caplog)


@pytest.mark.parametrize("decision", list(ReviewDecision))
async def test_tg812_c7_the_resolution_is_logged_with_who_and_what_without_text(
    decision: ReviewDecision, caplog: pytest.LogCaptureFixture
) -> None:
    setup = Setup()
    status = (
        ModerationStatus.APPROVED
        if decision is ReviewDecision.APPROVE
        else ModerationStatus.REJECTED
    )
    setup.resolves(status, ContentKind.POST)

    with caplog.at_level(logging.DEBUG, logger=LOGGER):
        await setup.service().resolve(REVIEW_ID, decision, MODERATOR_ID)

    infos = [
        r for r in caplog.records if r.name == LOGGER and r.levelno == logging.INFO
    ]
    assert len(infos) == 1
    message = infos[0].getMessage()
    assert str(REVIEW_ID) in message
    assert ContentKind.POST.value in message
    assert str(CONTENT_ID) in message
    # The decision as a word: not the status it leads to (approved, rejected).
    assert re.search(rf"\b{decision.value}\b", message)
    assert str(MODERATOR_ID) in message
    _assert_no_content_nor_trace_logged(caplog)


async def test_tg812_c3_a_rejected_post_revision_left_approved_is_not_announced() -> (
    None
):
    # The listener follows the decision, not the effective status: a rejected
    # revision leaves the post approved with its old text, nothing new to announce.
    setup = Setup()
    resolved = setup.resolves(ModerationStatus.APPROVED, ContentKind.POST)

    result = await setup.service().resolve(
        REVIEW_ID, ReviewDecision.REJECT, MODERATOR_ID
    )

    assert result == resolved
    assert setup.listener.refs == []
    assert setup.notifier.refs == [resolved.ref]
    assert setup.log == [f"resolve:{REVIEW_ID}", f"resolved:{CONTENT_ID}"]
