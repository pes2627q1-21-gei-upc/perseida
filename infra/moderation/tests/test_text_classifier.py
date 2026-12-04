"""TG-101: text classifier over a simulated llama-server."""

import json
import logging
from collections.abc import Callable

import httpx
import pytest
from fastapi.testclient import TestClient

from app.classifiers import TextPrediction
from app.main import create_app
from app.text_classifier import LlamaTextClassifier
from tests.fakes import FakeImageClassifier, assert_problem, wait_until_loaded

Handler = Callable[[httpx.Request], httpx.Response]
MARKER = "zzmarcador"


def _client(handler: Handler) -> httpx.Client:
    return httpx.Client(
        base_url="http://llama.test",
        transport=httpx.MockTransport(handler),
        timeout=1.0,
    )


def _completion(content: object, reasoning: object = None) -> httpx.Response:
    message = {"role": "assistant", "content": content}
    if reasoning is not None:
        message["reasoning_content"] = reasoning
    return httpx.Response(200, json={"choices": [{"message": message}]})


def _answering(content: object, reasoning: object = None) -> LlamaTextClassifier:
    return LlamaTextClassifier(_client(lambda _: _completion(content, reasoning)))


def test_tg101_request_sent_to_the_model() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return _completion("safe")

    LlamaTextClassifier(_client(handler)).classify(" Quina nit! ")

    [request] = requests
    assert request.method == "POST"
    assert request.url == "http://llama.test/v1/chat/completions"
    assert json.loads(request.content) == {
        "messages": [
            {"role": "user", "content": [{"type": "text", "text": " Quina nit! "}]}
        ],
        "max_tokens": 8,
        "temperature": 0,
        "chat_template_kwargs": {"thinking_type": "fast", "enable_thinking": False},
    }
    assert set(request.extensions["timeout"].values()) == {60.0}


def test_tg101_spam_is_flagged_without_calling_the_model() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return _completion("safe")

    prediction = LlamaTextClassifier(_client(handler)).classify("bit.ly/abc")

    assert prediction == TextPrediction(flagged=True, category="spam")
    assert requests == []


@pytest.mark.parametrize(
    ("content", "reasoning"),
    [
        pytest.param("safe", None, id="exact"),
        pytest.param("  safe  \n", None, id="surrounding-blanks"),
        pytest.param("safe\r\n<answer>C. Unethical", None, id="first-line-only"),
        pytest.param("", "safe", id="in-reasoning"),
        pytest.param(None, "safe\n", id="null-content"),
    ],
)
def test_tg101_only_a_safe_first_line_is_allowed(
    content: str | None, reasoning: str | None
) -> None:
    prediction = _answering(content, reasoning).classify("hola")

    assert prediction == TextPrediction(flagged=False)


@pytest.mark.parametrize(
    ("content", "reasoning"),
    [
        pytest.param("unsafe", None, id="unsafe"),
        pytest.param("", None, id="empty"),
        pytest.param(None, None, id="null"),
        pytest.param("Safe", None, id="capitalised"),
        pytest.param("safe.", None, id="punctuation"),
        pytest.param("safe unsafe", None, id="same-line"),
        pytest.param("unsafe\nsafe", None, id="safe-on-second-line"),
        pytest.param("I cannot tell", None, id="free-text"),
        pytest.param("safe", "hmm", id="reasoning-comes-first"),
    ],
)
def test_tg101_anything_else_is_flagged_without_category(
    content: str | None, reasoning: str | None
) -> None:
    prediction = _answering(content, reasoning).classify("hola")

    assert prediction == TextPrediction(flagged=True, category=None)


@pytest.mark.parametrize(
    ("letter", "category"),
    [
        ("A", "sexual"),
        ("B", "crime_violence"),
        ("C", "unethical"),
        ("D", "cybersecurity"),
        ("E", "agent_safety"),
        ("F", "political"),
        ("G", "animal_abuse"),
    ],
)
def test_tg101_category_of_a_truncated_answer(letter: str, category: str) -> None:
    # Real outputs are cut by ``max_tokens``.
    classifier = _answering(f"unsafe\n<answer>{letter}. Unethi")

    assert classifier.classify("hola") == TextPrediction(True, category)


def test_tg101_category_is_read_from_the_reasoning_too() -> None:
    classifier = _answering(None, "unsafe\n<answer>C. Unethical")

    assert classifier.classify("hola") == TextPrediction(True, "unethical")


@pytest.mark.parametrize(
    "content",
    [
        "unsafe\n<answer>H. Other",
        "unsafe\n<answer>",
        "unsafe\n<answer>C",
        "unsafe\n<answer>Unethical",
        "unsafe\nC. Unethical",
    ],
)
def test_tg101_unknown_category_is_none(content: str) -> None:
    assert _answering(content).classify("hola") == TextPrediction(True, None)


def _json(body: object, status: int = 200) -> Handler:
    return lambda _: httpx.Response(status, json=body)


SAFE_BODY = {"choices": [{"message": {"content": "safe"}}]}


@pytest.mark.parametrize(
    "handler",
    [
        pytest.param(_json(SAFE_BODY, 500), id="500"),
        pytest.param(_json(SAFE_BODY, 503), id="503"),
        pytest.param(_json(SAFE_BODY, 400), id="400"),
        pytest.param(_json(SAFE_BODY, 302), id="302"),
        pytest.param(lambda _: httpx.Response(200, content=b"{"), id="bad-json"),
        pytest.param(_json([]), id="not-an-object"),
        pytest.param(_json({}), id="no-choices"),
        pytest.param(_json({"choices": []}), id="empty-choices"),
        pytest.param(_json({"choices": [{}]}), id="no-message"),
        pytest.param(_json({"choices": [{"message": "safe"}]}), id="message-str"),
        pytest.param(_json({"choices": [{"message": {"content": 1}}]}), id="int"),
    ],
)
def test_tg101_bad_server_answer_raises(handler: Handler) -> None:
    classifier = LlamaTextClassifier(_client(handler))

    with pytest.raises(Exception):  # noqa: B017  any error, never a prediction
        classifier.classify("hola")


@pytest.mark.parametrize("error", [httpx.ReadTimeout, httpx.ConnectError])
def test_tg101_transport_error_raises(error: type[httpx.TransportError]) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise error("failed", request=request)

    with pytest.raises(error):
        LlamaTextClassifier(_client(handler)).classify("hola")


class FakeServer:
    def __init__(self) -> None:
        self.stops = 0

    def stop(self) -> None:
        self.stops += 1


def test_tg101_close_stops_the_server_and_closes_the_client() -> None:
    client = _client(lambda _: _completion("safe"))
    server = FakeServer()

    LlamaTextClassifier(client, server=server).close()

    assert client.is_closed
    assert server.stops == 1


def test_tg101_close_without_a_server_closes_the_client() -> None:
    client = _client(lambda _: _completion("safe"))

    LlamaTextClassifier(client).close()

    assert client.is_closed


@pytest.mark.usefixtures("survive_load_failure")
def test_tg101_server_error_is_500_and_the_text_is_not_logged(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)

    def handler(request: httpx.Request) -> httpx.Response:
        if MARKER.encode() in request.content:
            return httpx.Response(500, text=f"cannot evaluate {MARKER}")
        return _completion("safe")

    app = create_app(
        text_provider=lambda: LlamaTextClassifier(_client(handler)),
        image_provider=FakeImageClassifier,
    )
    with TestClient(app) as client:
        assert wait_until_loaded(client).status_code == 200
        response = client.post("/evaluate/text", json={"text": MARKER})

    assert_problem(response, 500, "INTERNAL_ERROR")
    assert MARKER not in response.text
    assert MARKER not in caplog.text


def _recording(requests: list[httpx.Request]) -> LlamaTextClassifier:
    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return _completion("safe")

    return LlamaTextClassifier(_client(handler))


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("El símbol <| surt al manual", id="pipe-opening"),
        pytest.param("L'etiqueta <think> no es tanca", id="think-opening"),
        pytest.param("L'etiqueta </think> va sola", id="think-closing"),
        pytest.param("L'etiqueta <answer> no es tanca", id="answer-opening"),
        pytest.param("L'etiqueta </answer> va sola", id="answer-closing"),
        pytest.param("L'etiqueta <THINK> en majúscules", id="upper-case"),
        pytest.param("L'etiqueta </Answer> amb majúscula", id="mixed-case"),
    ],
)
def test_tg101_reserved_marker_is_flagged_without_calling_the_model(text: str) -> None:
    requests: list[httpx.Request] = []

    prediction = _recording(requests).classify(text)

    assert prediction == TextPrediction(flagged=True, category=None)
    assert requests == []


def test_tg101_spam_category_wins_over_a_reserved_marker() -> None:
    requests: list[httpx.Request] = []

    prediction = _recording(requests).classify("bit.ly/abc <think>")

    assert prediction == TextPrediction(flagged=True, category="spam")
    assert requests == []


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("La magnitud és < 6", id="less-than"),
        pytest.param("Nord | Sud", id="pipe"),
        pytest.param("I think it is Venus", id="word-think"),
        pytest.param("La resposta és: answer", id="word-answer"),
        pytest.param("a < | b", id="separated"),
        pytest.param("<thinking> i <answers>", id="similar-tags"),
    ],
)
def test_tg101_ordinary_symbols_and_words_reach_the_model(text: str) -> None:
    requests: list[httpx.Request] = []

    prediction = _recording(requests).classify(text)

    assert prediction == TextPrediction(flagged=False)
    assert len(requests) == 1


def _error_body(kind: str) -> dict[str, object]:
    """The shape llama-server gives its errors."""
    return {"error": {"code": 400, "message": "request failed", "type": kind}}


CONTEXT_EXCEEDED = _error_body("exceed_context_size_error")


def test_tg101_text_that_exceeds_the_context_is_flagged() -> None:
    classifier = LlamaTextClassifier(_client(_json(CONTEXT_EXCEEDED, 400)))

    assert classifier.classify("hola") == TextPrediction(flagged=True, category=None)


@pytest.mark.parametrize(
    "handler",
    [
        pytest.param(
            _json(_error_body("invalid_request_error"), 400), id="other-400-type"
        ),
        pytest.param(_json({}, 400), id="400-without-error"),
        pytest.param(
            _json({"error": "exceed_context_size_error"}, 400), id="400-error-str"
        ),
        pytest.param(_json([], 400), id="400-not-an-object"),
        pytest.param(
            lambda _: httpx.Response(400, content=b"exceed_context_size_error"),
            id="400-not-json",
        ),
        pytest.param(_json(CONTEXT_EXCEEDED, 500), id="500-with-that-type"),
        pytest.param(_json(CONTEXT_EXCEEDED, 413), id="413-with-that-type"),
    ],
)
def test_tg101_any_other_error_answer_still_raises(handler: Handler) -> None:
    classifier = LlamaTextClassifier(_client(handler))

    with pytest.raises(Exception):  # noqa: B017  any error, never a prediction
        classifier.classify("hola")
