"""TG-101: unparseable bodies, unknown routes and methods, and the text body limit."""

import asyncio
import json
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from starlette.types import Message, Scope

from app.main import create_app
from tests.fakes import Service, assert_problem

TEXT_BODY_LIMIT = 16384
JSON_HEADERS = {"content-type": "application/json"}


def _padded_body(size: int) -> bytes:
    """A valid request padded with JSON whitespace up to ``size`` bytes."""
    body = b'{"text": "hola"}'
    return body + b" " * (size - len(body))


@pytest.mark.parametrize(
    "body",
    [
        pytest.param(b'{"text": "\xff\xfe"}', id="invalid-utf8"),
        pytest.param(b"[" * 8000 + b"]" * 8000, id="nested-arrays"),
        pytest.param(
            b'{"text": ' + b'{"a":' * 2700 + b"1" + b"}" * 2701, id="nested-objects"
        ),
        pytest.param(b"[" * 16000, id="nested-unterminated"),
        pytest.param(b'{"text": ' + b"9" * 5000 + b"}", id="huge-integer"),
    ],
)
def test_tg101_unparseable_text_body_is_422(
    client: TestClient, service: Service, body: bytes
) -> None:
    assert len(body) <= TEXT_BODY_LIMIT

    response = client.post("/evaluate/text", content=body, headers=JSON_HEADERS)

    assert_problem(response, 422, "VALIDATION_ERROR")
    assert service.text.calls == []


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_tg101_unknown_route_is_404_problem(client: TestClient, method: str) -> None:
    response = client.request(method, "/nope")

    assert_problem(response, 404, "NOT_FOUND")


@pytest.mark.parametrize(
    ("method", "path", "allowed"),
    [
        ("GET", "/evaluate/text", "POST"),
        ("PUT", "/evaluate/image", "POST"),
        ("POST", "/health", "GET"),
    ],
)
def test_tg101_wrong_method_is_405_problem_with_allow(
    client: TestClient, method: str, path: str, allowed: str
) -> None:
    response = client.request(method, path)

    assert_problem(response, 405, "METHOD_NOT_ALLOWED")
    assert response.headers["allow"] == allowed


def test_tg101_text_body_of_exactly_the_limit_is_evaluated(
    client: TestClient, service: Service
) -> None:
    response = client.post(
        "/evaluate/text",
        content=_padded_body(TEXT_BODY_LIMIT),
        headers=JSON_HEADERS,
    )

    assert response.status_code == 200
    assert service.text.calls == ["hola"]


def test_tg101_1000_characters_escaped_as_surrogate_pairs_pass(
    client: TestClient, service: Service
) -> None:
    text = "\U0001f600" * 1000
    body = json.dumps({"text": text}, ensure_ascii=True).encode()
    assert len(body) > 12_000

    response = client.post("/evaluate/text", content=body, headers=JSON_HEADERS)

    assert response.status_code == 200
    assert service.text.calls == [text]


@pytest.mark.parametrize("chunked", [False, True], ids=["sized", "chunked"])
@pytest.mark.parametrize("loaded", [True, False], ids=["ready", "loading"])
@pytest.mark.parametrize(
    "body",
    [
        pytest.param(_padded_body(TEXT_BODY_LIMIT + 1), id="valid-json"),
        pytest.param(b"x" * (TEXT_BODY_LIMIT + 1), id="not-json"),
    ],
)
def test_tg101_text_body_over_the_limit_is_413(
    service: Service, body: bytes, loaded: bool, chunked: bool
) -> None:
    def chunks() -> Iterator[bytes]:
        # No Content-Length: the limit has to apply to the bytes received.
        for start in range(0, len(body), 1024):
            yield body[start : start + 1024]

    if not loaded:
        service.text_loading.close()

    with service.ready() if loaded else service.running() as client:
        response = client.post(
            "/evaluate/text",
            content=chunks() if chunked else body,
            headers=JSON_HEADERS,
        )

        assert_problem(response, 413, "TEXT_TOO_LARGE")
        assert service.text.calls == []


def test_tg101_text_body_is_cut_while_reading(service: Service) -> None:
    # Called through ASGI: the test client would hand over the whole body at once.
    app = create_app(text_provider=service.load_text, image_provider=service.load_image)
    available = 256
    received = 0
    sent: list[Message] = []
    scope: Scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/evaluate/text",
        "raw_path": b"/evaluate/text",
        "root_path": "",
        "query_string": b"",
        "headers": [(b"content-type", b"application/json")],
        "client": ("test", 1),
        "server": ("test", 80),
    }

    async def receive() -> Message:
        nonlocal received
        received += 1
        return {
            "type": "http.request",
            "body": b" " * 1024,
            "more_body": received < available,
        }

    async def send(message: Message) -> None:
        sent.append(message)

    async def call() -> None:
        await app(scope, receive, send)

    asyncio.run(call())

    assert sent[0]["status"] == 413
    # 16 chunks fill the limit; the next one exceeds it and nothing more is read.
    assert received == TEXT_BODY_LIMIT // 1024 + 1
    assert service.text.calls == []
