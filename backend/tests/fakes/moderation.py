"""In-memory fakes of the moderation ports for the worker of the queue (TG-81) and
the human review (TG-812)."""

import uuid
from collections.abc import Callable
from datetime import datetime
from typing import TYPE_CHECKING

from pydantic import AwareDatetime

from app.domain.moderation.models import (
    ContentKind,
    ContentOutcome,
    ImageEvaluation,
    ModerationTarget,
    QueueItem,
    TextEvaluation,
    Verdict,
)

if TYPE_CHECKING:
    # Only in annotations (lazy in Python 3.14): while the review models of
    # TG-812 are missing, the fakes of the worker still import.
    from app.domain.moderation.models import (
        ModeratedRef,
        ResolvedReview,
        ReviewCursor,
        ReviewPage,
    )
    from app.domain.shared.moderation import ReviewDecision


class FakeModerationQueue:
    """ModerationQueue fake: ``claim_next`` does not consume, it returns the item
    with the lowest id whose ``next_attempt_at`` has passed for ``now``.

    Every call that changes the queue is appended to ``log`` (shared with the
    other fakes to check the order of the calls). Past ``claim_limit`` claims it
    raises, so a loop that never stops fails the test instead of hanging it.
    ``claim_error`` and ``complete_error``, when set, are raised by those calls
    (a ``complete`` that raises changes nothing).
    """

    def __init__(
        self,
        now: Callable[[], datetime],
        log: list[str] | None = None,
        *,
        claim_limit: int = 100,
    ) -> None:
        self._now = now
        self.log = log if log is not None else []
        self.items: dict[int, QueueItem] = {}
        self.claims = 0
        self.claim_limit = claim_limit
        self.claim_error: BaseException | None = None
        self.complete_error: BaseException | None = None
        self._next_id = 1

    async def enqueue(
        self, kind: ContentKind, content_id: uuid.UUID, version: int
    ) -> None:
        for item in self.items.values():
            if (item.kind, item.content_id, item.version) == (
                kind,
                content_id,
                version,
            ):
                return
        self.add(kind=kind, content_id=content_id, version=version)

    def add(
        self,
        *,
        kind: ContentKind = ContentKind.POST,
        content_id: uuid.UUID | None = None,
        version: int = 1,
        attempts: int = 0,
        next_attempt_at: datetime | None = None,
    ) -> QueueItem:
        item = QueueItem(
            id=self._next_id,
            kind=kind,
            content_id=content_id or uuid.uuid7(),
            version=version,
            attempts=attempts,
            next_attempt_at=next_attempt_at or self._now(),
        )
        self._next_id += 1
        self.items[item.id] = item
        return item

    async def claim_next(self) -> QueueItem | None:
        self.claims += 1
        if self.claims > self.claim_limit:
            raise AssertionError("the queue was claimed too many times")
        if self.claim_error is not None:
            raise self.claim_error
        ready = [i for i in self.items.values() if i.next_attempt_at <= self._now()]
        return min(ready, key=lambda i: i.id, default=None)

    async def complete(self, item_id: int) -> None:
        if self.complete_error is not None:
            raise self.complete_error
        self.log.append(f"complete:{item_id}")
        self.items.pop(item_id, None)

    async def fail(self, item_id: int, next_attempt_at: AwareDatetime) -> None:
        self.log.append(f"fail:{item_id}")
        item = self.items.get(item_id)
        if item is None:
            return
        self.items[item_id] = item.model_copy(
            update={"attempts": item.attempts + 1, "next_attempt_at": next_attempt_at}
        )


class FakeModeratedContent:
    """ModeratedContent fake: the versions that still wait for a verdict, by
    (kind, content id, version). Applying a verdict resolves the version, so it
    is not loaded again. ``applied_at`` keeps the ``now`` of each ``apply`` and
    ``applied_categories`` its ``(item id, verdict, category)`` (TG-812).
    ``load_error`` and ``apply_error``, when set, are raised by those calls (an
    ``apply`` that raises changes nothing)."""

    def __init__(self, log: list[str] | None = None) -> None:
        self.log = log if log is not None else []
        self.pending: dict[tuple[ContentKind, uuid.UUID, int], ModerationTarget] = {}
        self.loaded: list[int] = []
        self.applied: list[tuple[int, Verdict]] = []
        self.applied_at: list[datetime] = []
        self.applied_categories: list[tuple[int, Verdict, str | None]] = []
        self.load_error: BaseException | None = None
        self.apply_error: BaseException | None = None
        # TG-81 (#712): author and effective status of the content, by (kind, id)
        self.outcomes: dict[tuple[ContentKind, uuid.UUID], ContentOutcome] = {}

    def wait(self, item: QueueItem, target: ModerationTarget) -> None:
        self.pending[(item.kind, item.content_id, item.version)] = target

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        return self.outcomes.get((ref.kind, ref.content_id))

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        self.loaded.append(item.id)
        if self.load_error is not None:
            raise self.load_error
        return self.pending.get((item.kind, item.content_id, item.version))

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: AwareDatetime,
        category: str | None = None,
    ) -> None:
        if self.apply_error is not None:
            raise self.apply_error
        self.log.append(f"apply:{item.id}:{verdict.value}")
        self.applied.append((item.id, verdict))
        self.applied_at.append(now)
        self.applied_categories.append((item.id, verdict, category))
        self.pending.pop((item.kind, item.content_id, item.version), None)


class FakeContentEvaluator:
    """ContentEvaluator fake scripted by text and by image: each outcome is an
    evaluation to return or an exception (any ``BaseException``) to raise.
    Something not scripted fails the test with a KeyError. The category of a
    text is the one in ``categories`` (also None or one given with an allow,
    TG-812); without it, ``harassment`` when flagged and None when allowed."""

    def __init__(
        self,
        texts: dict[str, Verdict | BaseException] | None = None,
        images: dict[bytes, Verdict | BaseException] | None = None,
        categories: dict[str, str | None] | None = None,
    ) -> None:
        self.texts = texts or {}
        self.images = images or {}
        self.categories = categories or {}
        self.evaluated_texts: list[str] = []
        self.evaluated_images: list[bytes] = []

    async def evaluate_text(self, text: str) -> TextEvaluation:
        self.evaluated_texts.append(text)
        outcome = self.texts[text]
        if isinstance(outcome, BaseException):
            raise outcome
        default = None if outcome is Verdict.ALLOW else "harassment"
        category = self.categories.get(text, default)
        return TextEvaluation(verdict=outcome, category=category)

    async def evaluate_image(self, image: bytes) -> ImageEvaluation:
        self.evaluated_images.append(image)
        outcome = self.images[image]
        if isinstance(outcome, BaseException):
            raise outcome
        score = 0.1 if outcome is Verdict.ALLOW else 0.9
        return ImageEvaluation(verdict=outcome, score=score)


class FakeApprovedContentListener:
    """ApprovedContentListener fake (TG-81, #711; ``ModeratedRef`` since TG-812):
    appends ``approved:<content id>`` to ``log`` (shared with the other fakes to
    check the order of the calls) and keeps the refs it was told of. ``error``,
    when set, is raised after that."""

    def __init__(self, log: list[str] | None = None) -> None:
        self.log = log if log is not None else []
        self.refs: list[ModeratedRef] = []
        self.error: BaseException | None = None

    async def approved(self, ref: ModeratedRef) -> None:
        self.log.append(f"approved:{ref.content_id}")
        self.refs.append(ref)
        if self.error is not None:
            raise self.error


class FakeModerationStatusNotifier:
    """ModerationStatusNotifier fake (TG-81, #712; ``ModeratedRef`` since TG-812):
    appends ``resolved:<content id>`` to ``log`` (shared with the other fakes to
    check the order of the calls) and keeps the refs it was told of. ``error``,
    when set, is raised after that."""

    def __init__(self, log: list[str] | None = None) -> None:
        self.log = log if log is not None else []
        self.refs: list[ModeratedRef] = []
        self.error: BaseException | None = None

    async def resolved(self, ref: ModeratedRef) -> None:
        self.log.append(f"resolved:{ref.content_id}")
        self.refs.append(ref)
        if self.error is not None:
            raise self.error


class FakeModerationReviews:
    """ModerationReviews fake (TG-812): scripted, it does not filter nor resolve.

    ``page`` returns ``next_page`` and keeps its arguments in ``page_calls``.
    ``resolve`` returns or raises what ``outcomes`` has for the review id (one not
    scripted fails the test with a KeyError), keeps its arguments in
    ``resolve_calls`` and appends ``resolve:<review id>`` to ``log`` (shared with
    the listener and the notifier). Past ``call_limit`` calls of either method it
    raises, so a loop that never stops fails the test instead of hanging it.
    """

    def __init__(
        self,
        next_page: ReviewPage,
        log: list[str] | None = None,
        *,
        call_limit: int = 10,
    ) -> None:
        self.next_page = next_page
        self.log = log if log is not None else []
        self.outcomes: dict[int, ResolvedReview | BaseException] = {}
        self.page_calls: list[tuple[ContentKind | None, ReviewCursor | None, int]] = []
        self.resolve_calls: list[tuple[int, ReviewDecision, uuid.UUID, datetime]] = []
        self.call_limit = call_limit
        self._calls = 0

    def _count(self) -> None:
        self._calls += 1
        if self._calls > self.call_limit:
            raise AssertionError("the reviews were called too many times")

    async def page(
        self, kind: ContentKind | None, after: ReviewCursor | None, limit: int
    ) -> ReviewPage:
        self._count()
        self.page_calls.append((kind, after, limit))
        return self.next_page

    async def resolve(
        self,
        review_id: int,
        decision: ReviewDecision,
        *,
        moderator_id: uuid.UUID,
        now: AwareDatetime,
    ) -> ResolvedReview:
        self._count()
        self.resolve_calls.append((review_id, decision, moderator_id, now))
        self.log.append(f"resolve:{review_id}")
        outcome = self.outcomes[review_id]
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome
