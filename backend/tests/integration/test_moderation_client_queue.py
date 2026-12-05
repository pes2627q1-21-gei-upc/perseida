"""One request at a time and a total deadline per call, TG-101 (respx).

The simulated service is driven with events. Real time is only used where the
deadline itself is under test; every wait is bounded so a failure cannot hang the
suite. respx does not apply the httpx timeouts.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Coroutine
from typing import Any

import httpx
import pytest
import respx

from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import Verdict
from app.domain.shared.errors import ValidationError
from app.infrastructure.moderation.client import HttpContentEvaluator
from tests.integration.test_moderation_client import (
    ANSWER_MARK,
    BASE_URL,
    TEXT,
    assert_nothing_leaks,
)

# Never reached by the tests that drive the service with events.
LONG_DEADLINE = 30.0
SHORT_DEADLINE = 0.1
# Upper bound of any wait of a test.
GUARD = 5.0
KINDS = ["text", "image"]
BODIES: dict[str, dict[str, object]] = {
    "text": {"verdict": "allow", "category": None},
    "image": {"verdict": "allow", "score": 0.1},
}


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient() as client:
        yield client


@pytest.fixture(autouse=True)
def _capture_every_log(caplog: pytest.LogCaptureFixture) -> None:
    for name in (None, "httpx", "httpcore", "app"):
        caplog.set_level(logging.DEBUG, logger=name)


def call(evaluator: HttpContentEvaluator, kind: str) -> Coroutine[Any, Any, Any]:
    if kind == "text":
        return evaluator.evaluate_text(TEXT)
    return evaluator.evaluate_image(TEXT.encode())


class HeldService:
    """Keeps every request open until the test answers it."""

    def __init__(self) -> None:
        self.received: list[tuple[str, asyncio.Future[httpx.Response]]] = []
        self._arrived = asyncio.Event()
        respx.post(url__startswith=BASE_URL).mock(side_effect=self._handle)

    async def _handle(self, request: httpx.Request) -> httpx.Response:
        answer: asyncio.Future[httpx.Response] = (
            asyncio.get_running_loop().create_future()
        )
        self.received.append((request.url.path.rsplit("/", 1)[-1], answer))
        self._arrived.set()
        return await answer

    async def wait_for_requests(self, count: int, task: asyncio.Task[Any]) -> None:
        """Until ``count`` requests arrived; ``task`` is the one expected to."""
        async with asyncio.timeout(GUARD):
            while len(self.received) < count:
                if task.done():
                    task.result()
                    pytest.fail("the call finished without reaching the service")
                self._arrived.clear()
                arrival = asyncio.ensure_future(self._arrived.wait())
                await asyncio.wait({arrival, task}, return_when="FIRST_COMPLETED")
                arrival.cancel()

    def answer(self, index: int, status: int = 200) -> None:
        kind, future = self.received[index]
        future.set_result(httpx.Response(status, json=BODIES[kind]))


async def let_the_others_run() -> None:
    """Yields the loop enough times for a call that is not queued to be sent."""
    for _ in range(200):
        await asyncio.sleep(0)


async def finished(task: asyncio.Task[Any]) -> Any:
    done, _ = await asyncio.wait({task}, timeout=GUARD)
    assert done, "the call did not finish"
    return task.result()


@pytest.fixture
async def tasks() -> AsyncIterator[list[asyncio.Task[Any]]]:
    """Calls started by a test; none survives it."""
    started: list[asyncio.Task[Any]] = []
    yield started
    for task in started:
        task.cancel()
    await asyncio.gather(*started, return_exceptions=True)


def start(
    tasks: list[asyncio.Task[Any]], evaluator: HttpContentEvaluator, kind: str
) -> asyncio.Task[Any]:
    task = asyncio.create_task(call(evaluator, kind))
    tasks.append(task)
    return task


# --- one request at a time ------------------------------------------------------


@pytest.mark.parametrize("second_kind", KINDS)
@pytest.mark.parametrize("first_kind", KINDS)
@respx.mock
async def test_tg101_a_second_request_waits_for_the_first_answer(
    http: httpx.AsyncClient,
    tasks: list[asyncio.Task[Any]],
    first_kind: str,
    second_kind: str,
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE)
    first = start(tasks, evaluator, first_kind)
    await service.wait_for_requests(1, first)

    second = start(tasks, evaluator, second_kind)
    await let_the_others_run()

    assert [kind for kind, _ in service.received] == [first_kind]
    service.answer(0)
    assert (await finished(first)).verdict is Verdict.ALLOW
    await service.wait_for_requests(2, second)
    service.answer(1)
    assert (await finished(second)).verdict is Verdict.ALLOW
    assert [kind for kind, _ in service.received] == [first_kind, second_kind]


@respx.mock
async def test_tg101_two_instances_do_not_share_the_turn(
    http: httpx.AsyncClient, tasks: list[asyncio.Task[Any]]
) -> None:
    service = HeldService()
    first = start(tasks, HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE), "text")
    await service.wait_for_requests(1, first)

    second = start(tasks, HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE), "text")

    await service.wait_for_requests(2, second)


@pytest.mark.parametrize(
    ("outcome", "expected"),
    [
        (500, ExternalServiceError),
        (422, ValidationError),
        (httpx.ConnectError(ANSWER_MARK), ExternalServiceError),
    ],
    ids=["error-status", "rejected-input", "connection-error"],
)
@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_the_turn_is_released_after_an_error(
    http: httpx.AsyncClient,
    tasks: list[asyncio.Task[Any]],
    kind: str,
    outcome: int | Exception,
    expected: type[Exception],
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE)
    first = start(tasks, evaluator, kind)
    await service.wait_for_requests(1, first)
    second = start(tasks, evaluator, kind)
    await let_the_others_run()
    assert len(service.received) == 1

    if isinstance(outcome, int):
        service.answer(0, outcome)
    else:
        service.received[0][1].set_exception(outcome)

    with pytest.raises(expected):
        await finished(first)
    await service.wait_for_requests(2, second)
    service.answer(1)
    assert (await finished(second)).verdict is Verdict.ALLOW


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_a_cancelled_request_propagates_the_cancellation(
    http: httpx.AsyncClient, tasks: list[asyncio.Task[Any]], kind: str
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE)
    task = start(tasks, evaluator, kind)
    await service.wait_for_requests(1, task)

    task.cancel()

    with pytest.raises(asyncio.CancelledError):
        await finished(task)


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_the_turn_is_released_after_a_cancellation(
    http: httpx.AsyncClient, tasks: list[asyncio.Task[Any]], kind: str
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE)
    first = start(tasks, evaluator, kind)
    await service.wait_for_requests(1, first)
    second = start(tasks, evaluator, kind)
    await let_the_others_run()
    assert len(service.received) == 1

    first.cancel()

    await service.wait_for_requests(2, second)
    service.answer(1)
    assert (await finished(second)).verdict is Verdict.ALLOW
    assert first.cancelled()


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_cancelling_a_queued_call_keeps_the_turn_in_order(
    http: httpx.AsyncClient, tasks: list[asyncio.Task[Any]], kind: str
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, LONG_DEADLINE)
    first = start(tasks, evaluator, kind)
    await service.wait_for_requests(1, first)
    queued = start(tasks, evaluator, kind)
    await let_the_others_run()
    assert len(service.received) == 1

    queued.cancel()
    with pytest.raises(asyncio.CancelledError):
        await finished(queued)
    third = start(tasks, evaluator, kind)
    await let_the_others_run()

    # The first request is still open: nothing else may have been sent.
    assert len(service.received) == 1
    service.answer(0)
    await finished(first)
    await service.wait_for_requests(2, third)
    service.answer(1)
    assert (await finished(third)).verdict is Verdict.ALLOW


# --- the total deadline of a call -----------------------------------------------


async def assert_deadline_exceeded(
    task: asyncio.Task[Any], caplog: pytest.LogCaptureFixture
) -> None:
    with pytest.raises(ExternalServiceError) as raised:
        await finished(task)

    assert raised.value.code == MODERATION_UNAVAILABLE != MODERATION_REJECTED_INPUT
    assert_nothing_leaks(raised.value, caplog)


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_an_answer_that_never_comes_is_unavailable(
    http: httpx.AsyncClient,
    tasks: list[asyncio.Task[Any]],
    caplog: pytest.LogCaptureFixture,
    kind: str,
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, SHORT_DEADLINE)

    task = start(tasks, evaluator, kind)

    await assert_deadline_exceeded(task, caplog)
    assert len(service.received) == 1


class _EndlessBody(httpx.AsyncByteStream):
    """Keeps sending bytes, each one well within a per-operation timeout."""

    async def __aiter__(self) -> AsyncIterator[bytes]:
        while True:
            yield b" "
            await asyncio.sleep(SHORT_DEADLINE / 10)


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_the_deadline_covers_the_whole_body(
    http: httpx.AsyncClient,
    tasks: list[asyncio.Task[Any]],
    caplog: pytest.LogCaptureFixture,
    kind: str,
) -> None:
    respx.post(url__startswith=BASE_URL).mock(
        return_value=httpx.Response(200, stream=_EndlessBody())
    )
    evaluator = HttpContentEvaluator(http, BASE_URL, SHORT_DEADLINE)

    task = start(tasks, evaluator, kind)

    await assert_deadline_exceeded(task, caplog)


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_the_turn_is_released_after_the_deadline(
    http: httpx.AsyncClient, tasks: list[asyncio.Task[Any]], kind: str
) -> None:
    service = HeldService()
    evaluator = HttpContentEvaluator(http, BASE_URL, SHORT_DEADLINE)
    first = start(tasks, evaluator, kind)
    await service.wait_for_requests(1, first)
    second = start(tasks, evaluator, kind)
    await let_the_others_run()
    assert len(service.received) == 1

    # Nobody answers the first one: only its deadline frees the turn.
    await service.wait_for_requests(2, second)
    service.answer(1)

    assert (await finished(second)).verdict is Verdict.ALLOW
    with pytest.raises(ExternalServiceError):
        await finished(first)


@pytest.mark.parametrize("kind", KINDS)
@respx.mock
async def test_tg101_the_wait_for_the_turn_does_not_count_for_the_deadline(
    http: httpx.AsyncClient, tasks: list[asyncio.Task[Any]], kind: str
) -> None:
    # Each request takes 60 % of the deadline: the second call needs 120 % from
    # its start and the third 180 %, mostly waiting.
    deadline = 0.5
    in_flight: list[int] = [0]
    seen: list[int] = []

    async def slow(request: httpx.Request) -> httpx.Response:
        in_flight[0] += 1
        seen.append(in_flight[0])
        try:
            await asyncio.sleep(deadline * 0.6)
        finally:
            in_flight[0] -= 1
        return httpx.Response(200, json=BODIES[kind])

    respx.post(url__startswith=BASE_URL).mock(side_effect=slow)
    evaluator = HttpContentEvaluator(http, BASE_URL, deadline)

    calls = [start(tasks, evaluator, kind) for _ in range(3)]
    results = [await finished(task) for task in calls]

    assert [result.verdict for result in results] == [Verdict.ALLOW] * 3
    assert seen == [1, 1, 1]
