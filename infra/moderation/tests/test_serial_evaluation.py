"""TG-101 criterion 6: one evaluation at a time, shared by text and image."""

import threading
from concurrent.futures import Future, ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from tests.fakes import WAIT_SECONDS, Gate, Service

# Time given to a second evaluation to start while the first one is held. Correct
# code never starts it, so a slow machine cannot make these tests fail.
OVERLAP_SECONDS = 0.5


def _post(client: TestClient, endpoint: str) -> Response:
    response: Response
    if endpoint == "text":
        response = client.post("/evaluate/text", json={"text": "hola"})
    else:
        response = client.post("/evaluate/image", content=b"image")
    return response


class Evaluations:
    """Holds every evaluation until released and counts those running at once."""

    def __init__(self, service: Service) -> None:
        self._lock = threading.Lock()
        self._running = 0
        self.maximum = 0
        self.started = threading.Semaphore(0)
        self.release = Gate(open_=False)
        for classifier in (service.text, service.image):
            self._wrap(classifier)

    def _wrap(self, classifier: object) -> None:
        original = getattr(classifier, "classify")  # noqa: B009

        def classify(content: object) -> object:
            with self._lock:
                self._running += 1
                self.maximum = max(self.maximum, self._running)
            self.started.release()
            try:
                self.release.wait()
                return original(content)
            finally:
                with self._lock:
                    self._running -= 1

        setattr(classifier, "classify", classify)  # noqa: B010


@pytest.mark.parametrize("second", ["text", "image"])
@pytest.mark.parametrize("first", ["text", "image"])
def test_tg101_evaluations_never_overlap(
    service: Service, first: str, second: str
) -> None:
    with service.ready() as client, ThreadPoolExecutor(max_workers=2) as pool:
        evaluations = Evaluations(service)
        responses: list[Future[Response]] = []
        try:
            responses.append(pool.submit(_post, client, first))
            assert evaluations.started.acquire(timeout=WAIT_SECONDS)
            responses.append(pool.submit(_post, client, second))
            overlapped = evaluations.started.acquire(timeout=OVERLAP_SECONDS)
        finally:
            evaluations.release.open()

        statuses = [r.result(timeout=WAIT_SECONDS).status_code for r in responses]

    assert not overlapped
    assert evaluations.maximum == 1
    assert statuses == [200, 200]


@pytest.mark.parametrize("endpoint", ["text", "image"])
def test_tg101_health_answers_during_an_evaluation(
    service: Service, endpoint: str
) -> None:
    with service.ready() as client, ThreadPoolExecutor(max_workers=2) as pool:
        evaluations = Evaluations(service)
        try:
            evaluation = pool.submit(_post, client, endpoint)
            assert evaluations.started.acquire(timeout=WAIT_SECONDS)
            health = pool.submit(client.get, "/health").result(timeout=WAIT_SECONDS)
            assert not evaluation.done()
        finally:
            evaluations.release.open()

    assert health.status_code == 200


@pytest.mark.parametrize("endpoint", ["text", "image"])
def test_tg101_a_failed_evaluation_does_not_block_the_next_one(
    service: Service, endpoint: str
) -> None:
    with service.ready() as client, ThreadPoolExecutor(max_workers=1) as pool:
        service.text.error = service.image.error = RuntimeError("boom")
        failed = pool.submit(_post, client, endpoint).result(timeout=WAIT_SECONDS)
        service.text.error = service.image.error = None
        other = "image" if endpoint == "text" else "text"
        after = pool.submit(_post, client, other).result(timeout=WAIT_SECONDS)

    assert failed.status_code == 500
    assert after.status_code == 200
