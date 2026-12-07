"""Worker of the moderation queue (TG-81, task 4/8)."""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

import pytest

from app.application.moderation import worker as moderation_worker
from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import (
    ContentKind,
    ModerationTarget,
    QueueItem,
    Verdict,
)
from app.domain.shared.errors import ValidationError
from tests.fakes.moderation import (
    FakeContentEvaluator,
    FakeModeratedContent,
    FakeModerationQueue,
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

    def worker(self) -> moderation_worker.ModerationWorker:
        return moderation_worker.ModerationWorker(
            self.queue,
            self.content,
            self.images,
            self.evaluator,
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
    assert setup.log == [f"apply:{item.id}:allow", f"complete:{item.id}"]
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
    assert setup.log == [f"apply:{item.id}:{expected.value}", f"complete:{item.id}"]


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
    # TG-81 criteri 9: MODERATION_ENABLED=false -> allow sense cridar el servei
    setup = Setup(None)
    item = setup.with_image()

    assert await setup.worker().process_next() is True

    assert setup.images.read_paths == []
    assert setup.log == [f"apply:{item.id}:allow", f"complete:{item.id}"]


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


async def test_tg81_an_unexpected_error_propagates_and_keeps_the_item() -> None:
    # TG-81 criteri 14 (reinici): el que no s'ha acabat no es perd
    setup = Setup(FakeContentEvaluator(texts={TEXT: RuntimeError("boom")}))
    item = setup.waiting()

    with pytest.raises(RuntimeError):
        await setup.worker().process_next()

    assert setup.log == []
    assert list(setup.queue.items) == [item.id]


async def test_tg81_a_new_worker_finishes_what_the_previous_one_left() -> None:
    # TG-81 criteri 14 (reinici): un worker nou sobre la mateixa cua el processa
    setup = Setup(FakeContentEvaluator(texts={TEXT: RuntimeError("boom")}))
    item = setup.waiting()
    with pytest.raises(RuntimeError):
        await setup.worker().process_next()

    setup.evaluator = FakeContentEvaluator(texts={TEXT: Verdict.ALLOW})
    assert await setup.worker().process_next() is True

    assert setup.log == [f"apply:{item.id}:allow", f"complete:{item.id}"]
    assert setup.queue.items == {}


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
        now=setup.clock,
        sleep=sleeper,
        poll_seconds=POLL,
    )

    with pytest.raises(asyncio.CancelledError):
        await worker.run()

    assert len(setup.content.applied) == 2
    assert sleeper.calls == [POLL]
    assert setup.queue.claims == 3


async def test_tg81_run_survives_an_unexpected_error_without_logging_content(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-81 criteris 11 i 14: el bucle no mor i el log no porta contingut
    evaluator = FakeContentEvaluator(texts={TEXT: RuntimeError("boom")})
    setup = Setup(evaluator)
    item = setup.with_image()

    class RecoveringSleeper(Sleeper):
        async def __call__(self, seconds: float) -> None:
            # the service comes back during the first pause
            evaluator.texts[TEXT] = Verdict.ALLOW
            evaluator.images[IMAGE] = Verdict.ALLOW
            await super().__call__(seconds)

    sleeper = RecoveringSleeper(cancel_on=2)
    worker = moderation_worker.ModerationWorker(
        setup.queue,
        setup.content,
        setup.images,
        evaluator,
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
    assert errors[0].exc_info is not None
    _assert_no_content_logged(caplog)
