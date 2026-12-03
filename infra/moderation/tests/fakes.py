"""Simulated classifiers and app helpers for the contract tests."""

import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

from fastapi.testclient import TestClient
from httpx import Response

from app.classifiers import TextPrediction
from app.main import create_app

WAIT_SECONDS = 5.0


class Gate:
    """Blocks the caller until the test opens it."""

    def __init__(self, *, open_: bool = True) -> None:
        self._event = threading.Event()
        self.reached = threading.Event()
        if open_:
            self.open()

    def open(self) -> None:
        self._event.set()

    def close(self) -> None:
        self._event.clear()

    def wait(self) -> None:
        self.reached.set()
        if not self._event.wait(WAIT_SECONDS):
            raise TimeoutError("gate never opened")


class FakeTextClassifier:
    def __init__(self) -> None:
        self.calls: list[str] = []
        self.prediction = TextPrediction(flagged=False)
        self.error: Exception | None = None
        self.gate = Gate()
        self.closes = 0

    def classify(self, text: str) -> TextPrediction:
        self.gate.wait()
        self.calls.append(text)
        if self.error is not None:
            raise self.error
        return self.prediction

    def close(self) -> None:
        self.closes += 1


class FakeImageClassifier:
    def __init__(self) -> None:
        self.calls: list[bytes] = []
        self.score = 0.1
        self.error: Exception | None = None
        self.gate = Gate()

    def classify(self, data: bytes) -> float:
        self.gate.wait()
        self.calls.append(data)
        if self.error is not None:
            raise self.error
        return self.score


class Service:
    """The app wired to fake classifiers, with controllable model loading."""

    def __init__(self) -> None:
        self.text = FakeTextClassifier()
        self.image = FakeImageClassifier()
        self.text_loading = Gate()
        self.image_loading = Gate()

    def load_text(self) -> FakeTextClassifier:
        self.text_loading.wait()
        return self.text

    def load_image(self) -> FakeImageClassifier:
        self.image_loading.wait()
        return self.image

    def open_gates(self) -> None:
        self.text_loading.open()
        self.image_loading.open()
        self.text.gate.open()
        self.image.gate.open()

    @contextmanager
    def running(self, *, raise_server_exceptions: bool = False) -> Iterator[TestClient]:
        app = create_app(text_provider=self.load_text, image_provider=self.load_image)
        with TestClient(app, raise_server_exceptions=raise_server_exceptions) as client:
            try:
                yield client
            finally:
                # Never leave a loading thread blocked at shutdown.
                self.open_gates()

    @contextmanager
    def ready(self, *, raise_server_exceptions: bool = False) -> Iterator[TestClient]:
        """Running app once loading is over, without the warm-up call recorded."""
        with self.running(raise_server_exceptions=raise_server_exceptions) as client:
            wait_until_loaded(client)
            self.text.calls.clear()
            self.image.calls.clear()
            yield client


def wait_until_loaded(client: TestClient) -> Response:
    """Poll /health while it answers 503; the caller asserts on the result."""
    deadline = time.monotonic() + WAIT_SECONDS
    response: Response = client.get("/health")
    while response.status_code == 503 and time.monotonic() < deadline:
        time.sleep(0.01)
        response = client.get("/health")
    return response


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert set(body) == {"type", "title", "status", "detail", "code"}
    assert body["status"] == status
    assert body["code"] == code
    assert all(isinstance(body[key], str) for key in ("type", "title", "detail"))
