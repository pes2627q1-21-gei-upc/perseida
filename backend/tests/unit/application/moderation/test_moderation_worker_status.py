"""The worker tells the author the verdict of her content (TG-81, task 6/8, #712).

After each ``apply`` (an ``allow``, a ``flagged`` and the review sent at the 10th
unexpected failure) the worker tells its ``ModerationStatusNotifier``. It is best
effort: a failure of the notifier is logged without content and the item is
completed all the same. Nothing is told when no verdict is written.
"""

import logging

import pytest

from app.application.moderation import worker as moderation_worker
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import (
    UNEXPECTED_FAILURE_LIMIT,
    ContentKind,
    ModerationTarget,
    QueueItem,
    Verdict,
)
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeContentEvaluator,
    FakeModeratedContent,
    FakeModerationQueue,
    FakeModerationStatusNotifier,
)
from tests.fakes.posts import FakeImageStore
from tests.unit.application.moderation.test_moderation_worker import (
    TEXT,
    Clock,
    _content_error,
    _unavailable,
    _UnexpectedError,
)

POLL = 0.25


class _StepError(Exception):
    """The unexpected failure of a step that sends an item to review at the limit;
    its own class, so that its log is not taken for the one of the notifier."""


class StatusSetup:
    """A worker over in-memory fakes, with a notifier, that share one log."""

    def __init__(self, evaluator: FakeContentEvaluator | None) -> None:
        self.clock = Clock()
        self.log: list[str] = []
        self.queue = FakeModerationQueue(self.clock, self.log)
        self.content = FakeModeratedContent(self.log)
        self.images = FakeImageStore()
        self.evaluator = evaluator
        self.listener = FakeApprovedContentListener(self.log)
        self.notifier = FakeModerationStatusNotifier(self.log)

    def worker(self) -> moderation_worker.ModerationWorker:
        return moderation_worker.ModerationWorker(
            self.queue,
            self.content,
            self.images,
            self.evaluator,
            listener=self.listener,
            notifier=self.notifier,
            now=self.clock,
            poll_seconds=POLL,
        )

    def waiting(self, *, attempts: int = 0) -> QueueItem:
        item = self.queue.add(attempts=attempts)
        self.content.wait(item, ModerationTarget(text=TEXT))
        return item


def _verdict_setup(case: str) -> tuple[StatusSetup, QueueItem, Verdict]:
    """A content that gets a verdict: ``allow``, ``flagged`` or, at the 10th
    unexpected failure, a review (``flagged``)."""
    if case == "allow":
        setup = StatusSetup(FakeContentEvaluator(texts={TEXT: Verdict.ALLOW}))
        return setup, setup.waiting(), Verdict.ALLOW
    if case == "flagged":
        setup = StatusSetup(FakeContentEvaluator(texts={TEXT: Verdict.FLAGGED}))
        return setup, setup.waiting(), Verdict.FLAGGED
    if case == "moderation-off":
        setup = StatusSetup(None)
        return setup, setup.waiting(), Verdict.ALLOW
    setup = StatusSetup(FakeContentEvaluator(texts={TEXT: _StepError()}))
    return setup, setup.waiting(attempts=UNEXPECTED_FAILURE_LIMIT - 1), Verdict.FLAGGED


VERDICT_CASES = ["allow", "flagged", "moderation-off", "review-at-the-limit"]


def _assert_after_apply(setup: StatusSetup, item: QueueItem, verdict: Verdict) -> None:
    applied = f"apply:{item.id}:{verdict.value}"
    told = f"resolved:{item.content_id}"
    assert setup.log.count(told) == 1
    assert setup.log.index(applied) < setup.log.index(told)


@pytest.mark.parametrize("case", VERDICT_CASES)
async def test_tg81_status_each_verdict_is_told_to_the_notifier_after_apply(
    case: str,
) -> None:
    # TG-81 (#712): l'autora s'assabenta de cada veredicte (allow, flagged i la
    # revisio del 10e error), despres d'escriure'l; l'element es completa
    setup, item, verdict = _verdict_setup(case)

    assert await setup.worker().process_next() is True

    assert setup.notifier.refs == [item.ref]
    _assert_after_apply(setup, item, verdict)
    assert setup.log[-1] == f"complete:{item.id}"
    assert setup.queue.items == {}


def _no_verdict_setup(case: str) -> tuple[StatusSetup, QueueItem]:
    if case == "postponed":
        setup = StatusSetup(FakeContentEvaluator(texts={TEXT: _unavailable()}))
        return setup, setup.waiting()
    if case == "unexpected":
        setup = StatusSetup(FakeContentEvaluator(texts={TEXT: _UnexpectedError()}))
        return setup, setup.waiting()
    if case == "review-not-saved":
        setup = StatusSetup(FakeContentEvaluator(texts={TEXT: _UnexpectedError()}))
        item = setup.waiting(attempts=UNEXPECTED_FAILURE_LIMIT - 1)
        setup.content.apply_error = _UnexpectedError()
        return setup, item
    setup = StatusSetup(FakeContentEvaluator())
    return setup, setup.queue.add(kind=ContentKind.CHAT_MESSAGE, version=2)


@pytest.mark.parametrize(
    "case", ["postponed", "unexpected", "review-not-saved", "stale"]
)
async def test_tg81_status_nothing_is_told_without_a_verdict_written(
    case: str,
) -> None:
    # TG-81 (#712): ajornat, error inesperat, revisio que no s'ha pogut desar o
    # versio obsoleta: no hi ha veredicte nou, l'autora no rep res
    setup, _ = _no_verdict_setup(case)

    assert await setup.worker().process_next() is True

    assert setup.notifier.refs == []
    assert not any(step.startswith("resolved:") for step in setup.log)


def _assert_no_content_nor_trace_logged(caplog: pytest.LogCaptureFixture) -> None:
    logged = caplog.text + "".join(r.getMessage() for r in caplog.records)
    assert TEXT not in logged
    assert all(r.exc_info is None and r.exc_text is None for r in caplog.records)
    assert "Traceback" not in caplog.text


@pytest.mark.parametrize(
    "error",
    [_content_error(), ExternalServiceError("PUBSUB_UNAVAILABLE"), _UnexpectedError()],
    ids=["content-in-message", "external", "unexpected"],
)
@pytest.mark.parametrize("case", VERDICT_CASES)
async def test_tg81_status_a_failing_notifier_never_holds_back_the_item(
    case: str, error: Exception, caplog: pytest.LogCaptureFixture
) -> None:
    # TG-81 (#712): best effort: el veredicte ja es aplicat; l'element es completa
    # (no s'ajorna ni torna a la cua) i l'avis porta tipus, id i classe d'error,
    # sense contingut ni traca
    setup, item, verdict = _verdict_setup(case)
    setup.notifier.error = error

    with caplog.at_level(logging.DEBUG):
        assert await setup.worker().process_next() is True

    assert setup.content.applied == [(item.id, verdict)]
    assert setup.log[-1] == f"complete:{item.id}"
    assert not any(step.startswith("fail:") for step in setup.log)
    assert setup.queue.items == {}
    notices = [
        r
        for r in caplog.records
        if r.levelno >= logging.WARNING and type(error).__name__ in r.getMessage()
    ]
    assert len(notices) == 1
    assert notices[0].levelno == logging.WARNING
    message = notices[0].getMessage()
    assert str(item.content_id) in message
    assert item.kind.value in message
    _assert_no_content_nor_trace_logged(caplog)


async def test_tg81_status_a_failing_notifier_does_not_stop_the_approval() -> None:
    # TG-81 (#712): la difusio del que s'aprova (5/8) no depen de l'avis a l'autora
    setup, item, _ = _verdict_setup("allow")
    setup.notifier.error = _UnexpectedError()

    assert await setup.worker().process_next() is True

    assert setup.listener.refs == [item.ref]
