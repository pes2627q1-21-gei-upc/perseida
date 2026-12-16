"""Worker of the moderation queue (TG-81, tasks 4/8 and 5/8).

Task 5/8 (#711): after applying an ``allow`` and before completing the item, the
worker tells its ``ApprovedContentListener`` (best effort: a failure of the
listener is logged without content and the item is completed all the same).
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

import pydantic
import pytest

from app.application.moderation import worker as moderation_worker
from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import (
    RETRY_MAX_DELAY,
    ContentKind,
    ModerationTarget,
    QueueItem,
    Verdict,
    retry_delay,
)
from app.domain.shared.errors import ValidationError
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeContentEvaluator,
    FakeModeratedContent,
    FakeModerationQueue,
    FakeModerationStatusNotifier,
)
from tests.fakes.posts import FakeImageStore

TEXT = "un missatge sintetic per moderar"
IMAGE_PATH = "posts/0190-sintetica.jpg"
IMAGE = b"\xff\xd8bytes-sintetics"
POLL = 0.25


class Clock:
    def __init__(self) -> None:
        self.now = datetime(2026, 12, 7, 12, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        return self.now


class Setup:
    """A worker over in-memory fakes that share one log of calls."""

    def __init__(self, evaluator: FakeContentEvaluator | None) -> None:
        self.clock = Clock()
        self.log: list[str] = []
        self.queue = FakeModerationQueue(self.clock, self.log)
        self.content = FakeModeratedContent(self.log)
        self.images = FakeImageStore()
        self.evaluator = evaluator
        self.listener = FakeApprovedContentListener(self.log)
        # TG-81 (#712): its own log; the order with apply is checked apart
        self.notifier = FakeModerationStatusNotifier()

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

    def waiting(
        self, text: str = TEXT, image_path: str | None = None, *, attempts: int = 0
    ) -> QueueItem:
        item = self.queue.add(attempts=attempts)
        self.content.wait(item, ModerationTarget(text=text, image_path=image_path))
        return item

    def with_image(self, *, attempts: int = 0) -> QueueItem:
        self.images.files[IMAGE_PATH] = IMAGE
        return self.waiting(image_path=IMAGE_PATH, attempts=attempts)


def _rejected() -> ValidationError:
    return ValidationError(MODERATION_REJECTED_INPUT)


def _unavailable() -> ExternalServiceError:
    return ExternalServiceError(MODERATION_UNAVAILABLE)


async def test_tg81_an_empty_queue_is_no_progress_and_touches_nothing() -> None:
    # TG-81 criteri 14: sense res a la cua, el worker no fa res
    setup = Setup(FakeContentEvaluator())

    assert await setup.worker().process_next() is False

    assert setup.queue.claims == 1
    assert setup.content.loaded == []
    assert setup.log == []
    assert setup.images.read_paths == []


async def test_tg81_an_allowed_text_is_applied_and_then_completed() -> None:
    # TG-81 criteri 4: allow -> approved; complete despres d'aplicar
    setup = Setup(FakeContentEvaluator(texts={TEXT: Verdict.ALLOW}))
    item = setup.waiting()

    assert await setup.worker().process_next() is True

    assert setup.evaluator is not None
    assert setup.evaluator.evaluated_texts == [TEXT]
    # TG-81 (#711): the approval is announced after apply and before complete
    assert setup.log == [
        f"apply:{item.id}:allow",
        f"approved:{item.content_id}",
        f"complete:{item.id}",
    ]
    assert setup.listener.refs == [item.ref]
    assert setup.queue.items == {}


async def test_tg81_a_flagged_text_goes_to_review_and_is_completed() -> None:
    # TG-81 criteri 5: flagged -> revisio humana
    setup = Setup(FakeContentEvaluator(texts={TEXT: Verdict.FLAGGED}))
    item = setup.waiting()

    assert await setup.worker().process_next() is True

    assert setup.log == [f"apply:{item.id}:flagged", f"complete:{item.id}"]
    assert setup.queue.items == {}


async def test_tg81_a_flagged_text_does_not_read_nor_evaluate_the_image() -> None:
    # TG-81 criteri 5: el text ja la porta a revisio; la imatge no cal
    evaluator = FakeContentEvaluator(texts={TEXT: Verdict.FLAGGED})
    setup = Setup(evaluator)
    item = setup.with_image()

    assert await setup.worker().process_next() is True

    assert setup.images.read_paths == []
    assert evaluator.evaluated_images == []
    assert setup.content.applied == [(item.id, Verdict.FLAGGED)]


@pytest.mark.parametrize(
    ("image_verdict", "expected"),
    [(Verdict.ALLOW, Verdict.ALLOW), (Verdict.FLAGGED, Verdict.FLAGGED)],
)
async def test_tg81_an_allowed_text_takes_the_verdict_of_its_image(
    image_verdict: Verdict, expected: Verdict
) -> None:
    # TG-81 criteris 4 i 5: amb el text bo, mana el veredicte de la imatge
    evaluator = FakeContentEvaluator(
        texts={TEXT: Verdict.ALLOW}, images={IMAGE: image_verdict}
    )
    setup = Setup(evaluator)
    item = setup.with_image()

    assert await setup.worker().process_next() is True

    assert setup.images.read_paths == [IMAGE_PATH]
    assert evaluator.evaluated_images == [IMAGE]
    # TG-81 (#711): only an approval is announced
    announced = [f"approved:{item.content_id}"] if expected is Verdict.ALLOW else []
    assert setup.log == [
        f"apply:{item.id}:{expected.value}",
        *announced,
        f"complete:{item.id}",
    ]


async def test_tg81_a_missing_image_file_goes_to_review() -> None:
    # TG-81 criteri 5: fitxer absent -> revisio humana (decisio de la persona)
    evaluator = FakeContentEvaluator(texts={TEXT: Verdict.ALLOW})
    setup = Setup(evaluator)
    item = setup.waiting(image_path=IMAGE_PATH)

    assert await setup.worker().process_next() is True

    assert setup.images.read_paths == [IMAGE_PATH]
    assert evaluator.evaluated_images == []
    assert setup.log == [f"apply:{item.id}:flagged", f"complete:{item.id}"]


@pytest.mark.parametrize("source", ["text", "image"])
async def test_tg81_a_rejected_input_goes_to_review(source: str) -> None:
    # TG-81 criteri 5: el servei no accepta el contingut -> revisio humana
    if source == "text":
        evaluator = FakeContentEvaluator(texts={TEXT: _rejected()})
    else:
        evaluator = FakeContentEvaluator(
            texts={TEXT: Verdict.ALLOW}, images={IMAGE: _rejected()}
        )
    setup = Setup(evaluator)
    item = setup.with_image()

    assert await setup.worker().process_next() is True

    assert setup.log == [f"apply:{item.id}:flagged", f"complete:{item.id}"]
    assert setup.queue.items == {}


def _unavailable_setup(source: str, *, attempts: int) -> tuple[Setup, QueueItem]:
    if source == "text":
        evaluator = FakeContentEvaluator(texts={TEXT: _unavailable()})
    elif source == "image":
        evaluator = FakeContentEvaluator(
            texts={TEXT: Verdict.ALLOW}, images={IMAGE: _unavailable()}
        )
    else:
        evaluator = FakeContentEvaluator(
            texts={TEXT: Verdict.ALLOW}, images={IMAGE: Verdict.ALLOW}
        )
    setup = Setup(evaluator)
    setup.images.fails_read = source == "read"
    return setup, setup.with_image(attempts=attempts)


@pytest.mark.parametrize("source", ["text", "image", "read"])
async def test_tg81_an_unavailable_service_postpones_without_a_verdict(
    source: str,
) -> None:
    # TG-81 criteri 6: fail-closed; es reintenta al cap de 5 s x 2^intents
    setup, item = _unavailable_setup(source, attempts=3)
    start = setup.clock.now

    assert await setup.worker().process_next() is True

    assert setup.log == [f"fail:{item.id}"]
    assert setup.content.applied == []
    postponed = setup.queue.items[item.id]
    assert postponed.attempts == 4
    assert postponed.next_attempt_at == start + timedelta(seconds=40)


@pytest.mark.parametrize(
    ("attempts", "delay"),
    [
        (0, timedelta(seconds=5)),
        (1, timedelta(seconds=10)),
        (7, timedelta(minutes=5)),
    ],
)
async def test_tg81_the_postponement_follows_the_retry_delay_of_the_attempts(
    attempts: int, delay: timedelta
) -> None:
    # TG-81 criteri 6: espera exponencial amb tope de 5 min
    setup, item = _unavailable_setup("text", attempts=attempts)
    start = setup.clock.now

    await setup.worker().process_next()

    assert setup.queue.items[item.id].next_attempt_at == start + delay


async def test_tg81_a_postponed_item_comes_back_once_its_time_has_passed() -> None:
    # TG-81 criteri 6: el mateix element torna a sortir quan toca
    setup, item = _unavailable_setup("text", attempts=3)
    worker = setup.worker()
    start = setup.clock.now
    await worker.process_next()
    assert setup.evaluator is not None
    setup.evaluator.texts[TEXT] = Verdict.ALLOW
    setup.evaluator.images[IMAGE] = Verdict.ALLOW

    setup.clock.now = start + timedelta(seconds=39)
    assert await worker.process_next() is False
    assert setup.content.applied == []

    setup.clock.now = start + timedelta(seconds=40)
    assert await worker.process_next() is True
    assert setup.content.applied == [(item.id, Verdict.ALLOW)]
    assert setup.queue.items == {}


async def test_tg81_a_stale_version_is_completed_without_evaluating() -> None:
    # TG-81 criteri 7: orfe, versio obsoleta o ja resolt -> fora de la cua
    evaluator = FakeContentEvaluator()
    setup = Setup(evaluator)
    item = setup.queue.add(kind=ContentKind.CHAT_MESSAGE, version=2)

    assert await setup.worker().process_next() is True

    assert setup.content.loaded == [item.id]
    assert evaluator.evaluated_texts == []
    assert setup.images.read_paths == []
    assert setup.log == [f"complete:{item.id}"]
    assert setup.queue.items == {}


async def test_tg81_with_moderation_off_everything_is_allowed_without_reading() -> None:
    # TG-81 MODERATION_ENABLED: false -> allow sense cridar el servei
    setup = Setup(None)
    item = setup.with_image()

    assert await setup.worker().process_next() is True

    assert setup.images.read_paths == []
    # TG-81 (#711): moderation off approves, so the approval is announced too
    assert setup.log == [
        f"apply:{item.id}:allow",
        f"approved:{item.content_id}",
        f"complete:{item.id}",
    ]
    assert setup.listener.refs == [item.ref]


async def test_tg81_items_are_processed_one_by_one_in_queue_order() -> None:
    # TG-81 criteri 14: un a un, per ordre d'arribada
    setup = Setup(FakeContentEvaluator(texts={"primer": Verdict.ALLOW}))
    first = setup.waiting("primer")
    second = setup.waiting("segon")
    assert setup.evaluator is not None
    setup.evaluator.texts["segon"] = Verdict.FLAGGED
    worker = setup.worker()

    assert await worker.process_next() is True
    assert setup.content.applied == [(first.id, Verdict.ALLOW)]
    assert list(setup.queue.items) == [second.id]

    assert await worker.process_next() is True
    assert setup.content.applied == [
        (first.id, Verdict.ALLOW),
        (second.id, Verdict.FLAGGED),
    ]
    assert await worker.process_next() is False


# --- Unexpected errors after claim_next (TG-81, review of task 4/8) ------------

# Unexpected failures of an item after which a person reviews it. Decision of the
# person: the same counter as the outages of the service, which have no limit.
LIMIT = 10
UNEXPECTED_SOURCES = ["load", "text", "image", "read", "apply"]


class _UnexpectedError(Exception):
    """An unexpected error of a step of the worker: not the service being down."""


class _Probe(pydantic.BaseModel):
    count: int


def _content_error() -> pydantic.ValidationError:
    """A real pydantic error whose text quotes TEXT (as its input_value)."""
    try:
        _Probe.model_validate({"count": TEXT})
    except pydantic.ValidationError as error:
        assert TEXT in str(error)
        return error
    raise AssertionError("TEXT must not validate as an int")


class _ReadBreaksImageStore(FakeImageStore):
    async def read(self, path: str) -> bytes | None:
        self.read_paths.append(path)
        raise _UnexpectedError


def _broken_setup(
    source: str, *, attempts: int, error: Exception | None = None
) -> tuple[Setup, QueueItem]:
    """A post with an image whose processing fails, unexpectedly, at ``source``."""
    failure = error if error is not None else _UnexpectedError()
    evaluator = FakeContentEvaluator(
        texts={TEXT: Verdict.ALLOW}, images={IMAGE: Verdict.ALLOW}
    )
    if source == "text":
        evaluator.texts[TEXT] = failure
    if source == "image":
        evaluator.images[IMAGE] = failure
    setup = Setup(evaluator)
    if source == "read":
        setup.images = _ReadBreaksImageStore()
    item = setup.with_image(attempts=attempts)
    if source == "load":
        setup.content.load_error = failure
    if source == "apply":
        setup.content.apply_error = failure
    if source == "complete":
        setup.queue.complete_error = failure
    return setup, item


@pytest.mark.parametrize("attempts", [0, 3, LIMIT - 2])
@pytest.mark.parametrize("source", UNEXPECTED_SOURCES)
async def test_tg81_an_unexpected_error_postpones_the_item_by_its_retry_delay(
    source: str, attempts: int
) -> None:
    # TG-81 criteri 6: no es propaga; es reintenta com una caiguda del servei
    setup, item = _broken_setup(source, attempts=attempts)
    start = setup.clock.now

    assert await setup.worker().process_next() is True

    assert setup.log == [f"fail:{item.id}"]
    assert setup.content.applied == []
    postponed = setup.queue.items[item.id]
    assert postponed.attempts == attempts + 1
    assert postponed.next_attempt_at == start + retry_delay(attempts)


async def test_tg81_after_an_unexpected_error_the_next_item_is_taken() -> None:
    # TG-81 criteris 6 i 14: l'element aplacat no bloqueja la cua
    setup = Setup(
        FakeContentEvaluator(
            texts={"primer": _UnexpectedError(), "segon": Verdict.ALLOW}
        )
    )
    first = setup.waiting("primer")
    second = setup.waiting("segon")
    worker = setup.worker()

    assert await worker.process_next() is True
    assert await worker.process_next() is True

    assert setup.content.applied == [(second.id, Verdict.ALLOW)]
    assert list(setup.queue.items) == [first.id]
    assert setup.queue.items[first.id].attempts == 1


async def test_tg81_a_failed_complete_after_the_verdict_loses_nothing() -> None:
    # TG-81 criteri 6: el veredicte ja hi es; l'element torna i es completa
    setup, item = _broken_setup("complete", attempts=3)
    start = setup.clock.now
    worker = setup.worker()

    assert await worker.process_next() is True

    assert setup.log == [
        f"apply:{item.id}:allow",
        f"approved:{item.content_id}",
        f"fail:{item.id}",
    ]
    postponed = setup.queue.items[item.id]
    assert postponed.attempts == 4
    assert postponed.next_attempt_at == start + retry_delay(3)

    setup.queue.complete_error = None
    setup.clock.now = postponed.next_attempt_at
    assert await worker.process_next() is True

    assert setup.log[-1] == f"complete:{item.id}"
    assert setup.queue.items == {}
    assert setup.content.applied == [(item.id, Verdict.ALLOW)]
    assert setup.evaluator is not None
    assert setup.evaluator.evaluated_texts == [TEXT]
    # TG-81 (#711): already resolved on the second take, so announced only once
    assert setup.listener.refs == [item.ref]


@pytest.mark.parametrize("attempts", [LIMIT - 1, LIMIT + 10])
@pytest.mark.parametrize("source", ["load", "text", "image", "read"])
async def test_tg81_an_unexpected_failure_at_the_limit_sends_the_item_to_review(
    source: str, attempts: int
) -> None:
    # TG-81 criteri 5: a revisio humana despres de 10 errors inesperats
    setup, item = _broken_setup(source, attempts=attempts)

    assert await setup.worker().process_next() is True

    assert setup.log == [f"apply:{item.id}:flagged", f"complete:{item.id}"]
    assert setup.content.applied == [(item.id, Verdict.FLAGGED)]
    assert setup.content.applied_at == [setup.clock.now]
    assert setup.queue.items == {}


@pytest.mark.parametrize("source", ["apply", "complete"])
async def test_tg81_at_the_limit_a_review_that_cannot_be_saved_waits_5_minutes(
    source: str, caplog: pytest.LogCaptureFixture
) -> None:
    # TG-81 criteris 5 i 11: espera 5 min a la cua; error al log, sense contingut
    setup, item = _broken_setup(source, attempts=LIMIT - 1, error=_content_error())
    start = setup.clock.now

    with caplog.at_level(logging.DEBUG):
        assert await setup.worker().process_next() is True

    assert setup.log[-1] == f"fail:{item.id}"
    postponed = setup.queue.items[item.id]
    assert postponed.attempts == LIMIT
    assert postponed.next_attempt_at == start + RETRY_MAX_DELAY
    errors = [r for r in caplog.records if r.levelno >= logging.ERROR]
    assert len(errors) == 1
    assert "ValidationError" in errors[0].getMessage()
    _assert_no_content_logged(caplog)
    _assert_no_trace_logged(caplog)


@pytest.mark.parametrize(
    ("source", "steps"),
    [
        ("load", ["apply:{id}:flagged", "complete:{id}"]),
        ("apply", ["fail:{id}"]),
        (
            "complete",
            [
                "apply:{id}:allow",
                "approved:{content_id}",
                "apply:{id}:flagged",
                "fail:{id}",
            ],
        ),
    ],
)
async def test_tg81_an_external_error_outside_the_service_counts_to_the_limit(
    source: str, steps: list[str], caplog: pytest.LogCaptureFixture
) -> None:
    # TG-81 criteris 5 i 6: nomes la caiguda del servei de moderacio no te limit;
    # un ExternalServiceError del contingut o de la cua va a revisio al 10e intent
    setup, item = _broken_setup(source, attempts=LIMIT - 1, error=_unavailable())
    start = setup.clock.now

    with caplog.at_level(logging.DEBUG):
        assert await setup.worker().process_next() is True

    assert setup.log == [
        step.format(id=item.id, content_id=item.content_id) for step in steps
    ]
    assert "postponed" not in caplog.text
    if source != "load":
        postponed = setup.queue.items[item.id]
        assert postponed.next_attempt_at == start + RETRY_MAX_DELAY


async def test_tg81_at_the_limit_a_failing_apply_never_approves() -> None:
    # TG-81 criteri 5: amb apply trencat no s'escriu cap veredicte
    setup, item = _broken_setup("apply", attempts=LIMIT - 1)

    assert await setup.worker().process_next() is True

    assert setup.log == [f"fail:{item.id}"]
    assert setup.content.applied == []


@pytest.mark.parametrize("attempts", [LIMIT - 1, LIMIT + 10])
async def test_tg81_an_unavailable_service_has_no_limit_of_attempts(
    attempts: int,
) -> None:
    # TG-81 criteri 6: les caigudes del servei mai porten a revisio
    setup, item = _unavailable_setup("text", attempts=attempts)
    start = setup.clock.now

    assert await setup.worker().process_next() is True

    assert setup.log == [f"fail:{item.id}"]
    assert setup.content.applied == []
    assert setup.queue.items[item.id].next_attempt_at == start + RETRY_MAX_DELAY


async def test_tg81_the_verdict_is_applied_at_the_time_of_the_worker() -> None:
    # TG-81 criteri 4: apply rep el now del worker (edited_at d'una revisio)
    setup = Setup(FakeContentEvaluator(texts={TEXT: Verdict.ALLOW}))
    setup.waiting()
    setup.clock.now = datetime(2026, 12, 8, 3, 4, 5, tzinfo=UTC)

    await setup.worker().process_next()

    assert setup.content.applied_at == [datetime(2026, 12, 8, 3, 4, 5, tzinfo=UTC)]


async def test_tg81_an_error_taking_the_next_item_propagates() -> None:
    # TG-81 criteri 14: sense element no hi ha res a aplacar; ho tracta run
    setup = Setup(FakeContentEvaluator())
    setup.queue.claim_error = _UnexpectedError()

    with pytest.raises(_UnexpectedError):
        await setup.worker().process_next()


async def test_tg81_a_cancelled_step_propagates_and_keeps_the_item() -> None:
    # TG-81 criteri 6 (reinici): el que no s'ha acabat no es perd
    setup = Setup(FakeContentEvaluator(texts={TEXT: asyncio.CancelledError()}))
    item = setup.waiting()

    with pytest.raises(asyncio.CancelledError):
        await setup.worker().process_next()

    assert setup.log == []
    assert setup.queue.items == {item.id: item}


async def test_tg81_a_new_worker_finishes_what_the_previous_one_left() -> None:
    # TG-81 criteri 6 (reinici): un worker nou sobre la mateixa cua el processa
    setup = Setup(FakeContentEvaluator(texts={TEXT: asyncio.CancelledError()}))
    item = setup.waiting()
    with pytest.raises(asyncio.CancelledError):
        await setup.worker().process_next()

    setup.evaluator = FakeContentEvaluator(texts={TEXT: Verdict.ALLOW})
    assert await setup.worker().process_next() is True

    assert setup.log == [
        f"apply:{item.id}:allow",
        f"approved:{item.content_id}",
        f"complete:{item.id}",
    ]
    assert setup.queue.items == {}


def _assert_no_trace_logged(caplog: pytest.LogCaptureFixture) -> None:
    assert all(r.exc_info is None and r.exc_text is None for r in caplog.records)
    assert "Traceback" not in caplog.text


@pytest.mark.parametrize("attempts", [0, LIMIT - 1])
async def test_tg81_an_unexpected_error_is_logged_without_content_nor_trace(
    attempts: int, caplog: pytest.LogCaptureFixture
) -> None:
    # TG-81 criteri 11: nom del tipus, tipus de contingut, id i intents; res mes
    setup, item = _broken_setup("load", attempts=attempts, error=_content_error())

    with caplog.at_level(logging.DEBUG):
        assert await setup.worker().process_next() is True

    notices = [r for r in caplog.records if r.levelno >= logging.WARNING]
    assert notices
    message = notices[0].getMessage()
    assert "ValidationError" in message
    assert str(item.content_id) in message
    assert item.kind.value in message
    _assert_no_content_logged(caplog)
    _assert_no_trace_logged(caplog)


def _assert_no_content_logged(caplog: pytest.LogCaptureFixture) -> None:
    logged = caplog.text + "".join(r.getMessage() for r in caplog.records)
    assert TEXT not in logged
    assert IMAGE_PATH not in logged
    assert repr(IMAGE) not in logged


async def test_tg81_a_postponement_is_a_warning_without_the_content(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-81 criteri 11: logs sense contingut; si el codi d'error
    setup, _ = _unavailable_setup("image", attempts=1)

    with caplog.at_level(logging.DEBUG):
        await setup.worker().process_next()

    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert MODERATION_UNAVAILABLE in warnings[0].getMessage()
    _assert_no_content_logged(caplog)


class Sleeper:
    """Fake ``sleep`` that records each wait and ends ``run`` with a
    CancelledError on the call number ``cancel_on``."""

    def __init__(self, cancel_on: int) -> None:
        self.cancel_on = cancel_on
        self.calls: list[float] = []

    async def __call__(self, seconds: float) -> None:
        self.calls.append(seconds)
        if len(self.calls) >= self.cancel_on:
            raise asyncio.CancelledError


async def test_tg81_run_sleeps_only_when_there_is_no_progress() -> None:
    # TG-81 criteri 14: processa sense pausa mentre hi ha feina
    setup = Setup(FakeContentEvaluator(texts={"a": Verdict.ALLOW, "b": Verdict.ALLOW}))
    setup.waiting("a")
    setup.waiting("b")
    sleeper = Sleeper(cancel_on=1)
    worker = moderation_worker.ModerationWorker(
        setup.queue,
        setup.content,
        setup.images,
        setup.evaluator,
        listener=setup.listener,
        notifier=setup.notifier,
        now=setup.clock,
        sleep=sleeper,
        poll_seconds=POLL,
    )

    with pytest.raises(asyncio.CancelledError):
        await worker.run()

    assert len(setup.content.applied) == 2
    assert len(setup.listener.refs) == 2
    assert sleeper.calls == [POLL]
    assert setup.queue.claims == 3


async def test_tg81_run_survives_an_unexpected_error_without_logging_content(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-81 criteris 6 i 11: el bucle no mor i el log no porta contingut ni traca
    evaluator = FakeContentEvaluator(
        texts={TEXT: Verdict.ALLOW}, images={IMAGE: Verdict.ALLOW}
    )
    setup = Setup(evaluator)
    item = setup.with_image()
    setup.queue.claim_error = _content_error()

    class RecoveringSleeper(Sleeper):
        async def __call__(self, seconds: float) -> None:
            # the queue comes back during the first pause
            setup.queue.claim_error = None
            await super().__call__(seconds)

    sleeper = RecoveringSleeper(cancel_on=2)
    worker = moderation_worker.ModerationWorker(
        setup.queue,
        setup.content,
        setup.images,
        evaluator,
        listener=setup.listener,
        notifier=setup.notifier,
        now=setup.clock,
        sleep=sleeper,
        poll_seconds=POLL,
    )

    with caplog.at_level(logging.DEBUG), pytest.raises(asyncio.CancelledError):
        await worker.run()

    assert sleeper.calls == [POLL, POLL]
    assert setup.content.applied == [(item.id, Verdict.ALLOW)]
    errors = [r for r in caplog.records if r.levelno >= logging.ERROR]
    assert len(errors) == 1
    assert "ValidationError" in errors[0].getMessage()
    _assert_no_content_logged(caplog)
    _assert_no_trace_logged(caplog)


# --- TG-81 task 5/8 (#711): the approval is announced to the listener ---------


@pytest.mark.parametrize("moderation", ["on", "off"])
async def test_tg81_t5_an_approved_item_is_announced_before_it_is_completed(
    moderation: str,
) -> None:
    # TG-81 (#711): el worker difon el que aprova; abans de complete, perque si
    # complete falla l'element torna i ja no es torna a anunciar
    evaluator = None
    if moderation == "on":
        evaluator = FakeContentEvaluator(texts={TEXT: Verdict.ALLOW})
    setup = Setup(evaluator)
    item = setup.waiting()

    assert await setup.worker().process_next() is True

    assert setup.listener.refs == [item.ref]
    assert setup.log == [
        f"apply:{item.id}:allow",
        f"approved:{item.content_id}",
        f"complete:{item.id}",
    ]


def _not_approved_setup(case: str) -> tuple[Setup, QueueItem]:
    if case == "flagged":
        setup = Setup(FakeContentEvaluator(texts={TEXT: Verdict.FLAGGED}))
        return setup, setup.waiting()
    if case == "rejected":
        setup = Setup(FakeContentEvaluator(texts={TEXT: _rejected()}))
        return setup, setup.waiting()
    if case == "postponed":
        return _unavailable_setup("text", attempts=0)
    if case == "unexpected":
        return _broken_setup("text", attempts=0)
    if case == "review-at-the-limit":
        return _broken_setup("text", attempts=LIMIT - 1)
    setup = Setup(FakeContentEvaluator())
    return setup, setup.queue.add(kind=ContentKind.CHAT_MESSAGE, version=2)


@pytest.mark.parametrize(
    "case",
    [
        "flagged",
        "rejected",
        "postponed",
        "unexpected",
        "review-at-the-limit",
        "stale",
    ],
)
async def test_tg81_t5_nothing_but_an_approval_is_announced(case: str) -> None:
    # TG-81 (#711): ni flagged, ni ajornat, ni errors inesperats (tampoc quan va a
    # revisio pel limit), ni versio obsoleta
    setup, _ = _not_approved_setup(case)

    assert await setup.worker().process_next() is True

    assert setup.listener.refs == []
    assert not any(step.startswith("approved:") for step in setup.log)


@pytest.mark.parametrize(
    "error",
    [_content_error(), ExternalServiceError("PUBSUB_UNAVAILABLE"), _UnexpectedError()],
    ids=["content-in-message", "external", "unexpected"],
)
async def test_tg81_t5_a_failing_listener_never_holds_back_the_item(
    error: Exception, caplog: pytest.LogCaptureFixture
) -> None:
    # TG-81 (#711): best effort: el veredicte ja es aplicat; l'element es completa
    # (no s'ajorna ni compta com a error) i l'avis no porta contingut ni traca
    setup = Setup(FakeContentEvaluator(texts={TEXT: Verdict.ALLOW}))
    item = setup.waiting()
    setup.listener.error = error

    with caplog.at_level(logging.DEBUG):
        assert await setup.worker().process_next() is True

    assert setup.log == [
        f"apply:{item.id}:allow",
        f"approved:{item.content_id}",
        f"complete:{item.id}",
    ]
    assert setup.queue.items == {}
    assert setup.content.applied == [(item.id, Verdict.ALLOW)]
    warnings = [r for r in caplog.records if r.levelno >= logging.WARNING]
    assert [r.levelno for r in warnings] == [logging.WARNING]
    message = warnings[0].getMessage()
    assert type(error).__name__ in message
    assert str(item.content_id) in message
    assert item.kind.value in message
    assert "postponed" not in message
    _assert_no_content_logged(caplog)
    _assert_no_trace_logged(caplog)


# --- TG-812 task 1/5 (#844): the worker keeps the category of a flagged text ---

# A category the evaluator gives with an allow: never kept (TG-812 criteri 2).
ALLOW_CATEGORY = "insult"


@pytest.mark.parametrize("category", ["insult", "harassment", None])
@pytest.mark.parametrize("with_image", [False, True], ids=["text", "text+image"])
async def test_tg812_a_flagged_text_is_applied_with_the_category_of_the_evaluator(
    category: str | None, with_image: bool
) -> None:
    # TG-812 criteri 2: el text marcat porta a apply la categoria de l'avaluador,
    # tal com ve (tambe None si no en dona cap)
    evaluator = FakeContentEvaluator(
        texts={TEXT: Verdict.FLAGGED}, categories={TEXT: category}
    )
    setup = Setup(evaluator)
    item = setup.with_image() if with_image else setup.waiting()

    assert await setup.worker().process_next() is True

    assert setup.content.applied_categories == [(item.id, Verdict.FLAGGED, category)]
    assert setup.log == [f"apply:{item.id}:flagged", f"complete:{item.id}"]


def _uncategorised_setup(case: str) -> tuple[Setup, QueueItem]:
    """A post whose verdict is not a flagged text, with a text that the
    evaluator allows with ALLOW_CATEGORY whenever the text is evaluated."""
    categories: dict[str, str | None] = {TEXT: ALLOW_CATEGORY}
    allowed_text: dict[str, Verdict | BaseException] = {TEXT: Verdict.ALLOW}
    if case == "moderation-off":
        setup = Setup(None)
        return setup, setup.with_image()
    if case in ("allowed-text", "missing-image"):
        setup = Setup(FakeContentEvaluator(texts=allowed_text, categories=categories))
        if case == "missing-image":
            return setup, setup.waiting(image_path=IMAGE_PATH)
        return setup, setup.waiting()
    if case == "rejected-text":
        setup = Setup(FakeContentEvaluator(texts={TEXT: _rejected()}))
        return setup, setup.with_image()
    if case.startswith("limit-"):
        setup, item = _broken_setup(case.removeprefix("limit-"), attempts=LIMIT - 1)
        assert setup.evaluator is not None
        setup.evaluator.categories[TEXT] = ALLOW_CATEGORY
        return setup, item
    image_outcomes: dict[str, Verdict | BaseException] = {
        "allowed-image": Verdict.ALLOW,
        "flagged-image": Verdict.FLAGGED,
        "rejected-image": _rejected(),
    }
    setup = Setup(
        FakeContentEvaluator(
            texts=allowed_text,
            images={IMAGE: image_outcomes[case]},
            categories=categories,
        )
    )
    return setup, setup.with_image()


@pytest.mark.parametrize(
    ("case", "verdict"),
    [
        ("allowed-text", Verdict.ALLOW),
        ("allowed-image", Verdict.ALLOW),
        ("moderation-off", Verdict.ALLOW),
        ("flagged-image", Verdict.FLAGGED),
        ("missing-image", Verdict.FLAGGED),
        ("rejected-text", Verdict.FLAGGED),
        ("rejected-image", Verdict.FLAGGED),
        ("limit-load", Verdict.FLAGGED),
        ("limit-text", Verdict.FLAGGED),
        ("limit-image", Verdict.FLAGGED),
        ("limit-read", Verdict.FLAGGED),
    ],
)
async def test_tg812_a_verdict_not_given_by_a_flagged_text_has_no_category(
    case: str, verdict: Verdict
) -> None:
    # TG-812 criteri 2: nomes el text marcat te categoria; ni l'allow (encara que
    # l'avaluador en doni), ni la imatge, ni el fitxer absent, ni l'entrada
    # rebutjada, ni la revisio pel limit d'errors inesperats
    setup, item = _uncategorised_setup(case)

    assert await setup.worker().process_next() is True

    assert setup.content.applied_categories == [(item.id, verdict, None)]
    assert setup.queue.items == {}
