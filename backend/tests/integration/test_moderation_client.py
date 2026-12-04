"""HttpContentEvaluator against a simulated moderation service (respx), TG-101.

Contract: ``infra/moderation/app`` and the vault note
arquitectura/components/moderation.md. A real httpx client; neither PostgreSQL
nor Redis is needed.
"""

import json
import logging
import traceback
from collections.abc import AsyncIterator

import httpx
import pytest
import respx

from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import TextEvaluation, Verdict
from app.domain.moderation.ports import ContentEvaluator
from app.domain.shared.errors import ValidationError
from app.infrastructure.moderation.client import (
    HttpContentEvaluator,
    build_moderation_http,
)

BASE_URL = "http://moderation.test:8000"
TEXT_URL = f"{BASE_URL}/evaluate/text"
TEXT = "synthetic-content-tg101 about the Perseids"
ANSWER_MARK = "synthetic-answer-tg101"
TIMEOUT_SECONDS = 3.5
ALLOW = {"verdict": "allow", "category": None}


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient() as client:
        yield client


@pytest.fixture
def evaluator(http: httpx.AsyncClient) -> ContentEvaluator:
    return HttpContentEvaluator(http, BASE_URL, TIMEOUT_SECONDS)


@pytest.fixture(autouse=True)
def _capture_every_log(caplog: pytest.LogCaptureFixture) -> None:
    # configure_logging() may have left httpx and httpcore at WARNING.
    for name in (None, "httpx", "httpcore", "app"):
        caplog.set_level(logging.DEBUG, logger=name)


def assert_nothing_leaks(
    error: Exception,
    caplog: pytest.LogCaptureFixture,
    sent: tuple[str, ...] = (TEXT,),
) -> None:
    """Neither the content sent nor the answer reaches the error or the logs."""
    shown = "".join(traceback.format_exception(error))
    logged = "\n".join(
        [caplog.text, *(repr(record.__dict__) for record in caplog.records)]
    )
    for secret in (*sent, ANSWER_MARK):
        assert secret not in shown
        assert secret not in str(error)
        assert secret not in repr(error)
        assert secret not in logged
    assert error.__cause__ is None
    assert error.__context__ is None or error.__suppress_context__


# --- the request ----------------------------------------------------------------


@respx.mock
async def test_tg101_posts_the_text_as_json(evaluator: ContentEvaluator) -> None:
    route = respx.post(TEXT_URL).respond(json=ALLOW)

    await evaluator.evaluate_text(TEXT)

    assert route.call_count == 1
    request = route.calls.last.request
    assert request.headers["Content-Type"] == "application/json"
    assert json.loads(request.content) == {"text": TEXT}


@pytest.mark.parametrize("base_url", [BASE_URL, f"{BASE_URL}/"])
@respx.mock
async def test_tg101_the_base_url_may_end_with_a_slash(
    http: httpx.AsyncClient, base_url: str
) -> None:
    route = respx.post(url__regex=r".*").respond(json=ALLOW)

    await HttpContentEvaluator(http, base_url, TIMEOUT_SECONDS).evaluate_text(TEXT)

    assert str(route.calls.last.request.url) == TEXT_URL


@respx.mock
async def test_tg101_applies_the_configured_timeout(
    evaluator: ContentEvaluator,
) -> None:
    route = respx.post(TEXT_URL).respond(json=ALLOW)

    await evaluator.evaluate_text(TEXT)

    timeout = route.calls.last.request.extensions["timeout"]
    assert set(timeout.values()) == {TIMEOUT_SECONDS}


@pytest.mark.parametrize(
    "text",
    ["  padded text \n", "", "a" * 5000],
    ids=["untrimmed", "empty", "long"],
)
@respx.mock
async def test_tg101_the_text_is_sent_as_received_and_the_service_judges_it(
    evaluator: ContentEvaluator, text: str
) -> None:
    route = respx.post(TEXT_URL).respond(json=ALLOW)

    await evaluator.evaluate_text(text)

    assert json.loads(route.calls.last.request.content) == {"text": text}


@respx.mock
async def test_tg101_the_same_text_is_evaluated_every_time(
    evaluator: ContentEvaluator,
) -> None:
    route = respx.post(TEXT_URL).mock(
        side_effect=[
            httpx.Response(200, json=ALLOW),
            httpx.Response(200, json={"verdict": "flagged", "category": "spam"}),
        ]
    )

    first = await evaluator.evaluate_text(TEXT)
    second = await evaluator.evaluate_text(TEXT)

    assert (first.verdict, second.verdict) == (Verdict.ALLOW, Verdict.FLAGGED)
    assert route.call_count == 2


async def test_tg101_the_moderation_client_ignores_the_environment_proxies() -> None:
    async with build_moderation_http() as client:
        assert isinstance(client, httpx.AsyncClient)
        assert client.trust_env is False
        assert client.follow_redirects is False


# --- a valid answer -------------------------------------------------------------


@pytest.mark.parametrize(
    ("answer", "expected"),
    [
        (ALLOW, TextEvaluation(verdict=Verdict.ALLOW, category=None)),
        (
            {"verdict": "flagged", "category": "spam"},
            TextEvaluation(verdict=Verdict.FLAGGED, category="spam"),
        ),
        (
            {"verdict": "flagged", "category": None},
            TextEvaluation(verdict=Verdict.FLAGGED, category=None),
        ),
        (
            {"verdict": "flagged", "category": "spam", "extra": ANSWER_MARK},
            TextEvaluation(verdict=Verdict.FLAGGED, category="spam"),
        ),
    ],
    ids=["allow", "flagged", "flagged-without-category", "extra-fields"],
)
@respx.mock
async def test_tg101_converts_the_answer(
    evaluator: ContentEvaluator,
    answer: dict[str, object],
    expected: TextEvaluation,
) -> None:
    respx.post(TEXT_URL).respond(json=answer)

    assert await evaluator.evaluate_text(TEXT) == expected


# --- the service rejects the input ----------------------------------------------


@pytest.mark.parametrize(
    ("status", "code"),
    [(400, "VALIDATION_ERROR"), (413, "TEXT_TOO_LARGE"), (422, "VALIDATION_ERROR")],
)
@respx.mock
async def test_tg101_a_rejected_input_is_a_validation_error(
    evaluator: ContentEvaluator,
    caplog: pytest.LogCaptureFixture,
    status: int,
    code: str,
) -> None:
    route = respx.post(TEXT_URL).respond(
        status,
        json={**ALLOW, "code": code, "detail": ANSWER_MARK},
        headers={"Content-Type": "application/problem+json"},
    )

    with pytest.raises(ValidationError) as raised:
        await evaluator.evaluate_text(TEXT)

    assert raised.value.code == MODERATION_REJECTED_INPUT == "MODERATION_REJECTED_INPUT"
    assert route.call_count == 1
    assert_nothing_leaks(raised.value, caplog)


@pytest.mark.parametrize("surrogate", ["\ud800", "\udc00"], ids=["high", "low"])
@respx.mock
async def test_tg101_a_lone_surrogate_is_a_rejected_input(
    evaluator: ContentEvaluator,
    caplog: pytest.LogCaptureFixture,
    surrogate: str,
) -> None:
    head, tail = "synthetic-head-tg101", "synthetic-tail-tg101"
    text = f"{head}{surrogate}{tail}"
    route = respx.post(TEXT_URL).respond(json=ALLOW)

    with pytest.raises(ValidationError) as raised:
        await evaluator.evaluate_text(text)

    assert raised.value.code == MODERATION_REJECTED_INPUT
    assert not route.called
    # A traceback or a log may show the content raw, in part or escaped.
    escaped = surrogate.encode("unicode_escape").decode()
    assert_nothing_leaks(raised.value, caplog, (text, head, tail, surrogate, escaped))


# --- the service is unavailable: never an allow ---------------------------------


async def assert_unavailable(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture
) -> None:
    with pytest.raises(ExternalServiceError) as raised:
        await evaluator.evaluate_text(TEXT)

    assert raised.value.code == MODERATION_UNAVAILABLE == "MODERATION_UNAVAILABLE"
    assert_nothing_leaks(raised.value, caplog)


@pytest.mark.parametrize(
    "status",
    [201, 202, 204, 206, 401, 403, 404, 405, 409, 415, 429, 500, 502, 503, 504],
)
@respx.mock
async def test_tg101_any_other_status_is_unavailable(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture, status: int
) -> None:
    # A body that would be valid with a 200: the status alone decides.
    route = respx.post(TEXT_URL).respond(status, json={**ALLOW, "extra": ANSWER_MARK})

    await assert_unavailable(evaluator, caplog)

    assert route.call_count == 1


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
@respx.mock
async def test_tg101_a_redirect_is_not_followed(
    caplog: pytest.LogCaptureFixture, status: int
) -> None:
    target = respx.route(url=f"{BASE_URL}/elsewhere").respond(json=ALLOW)
    respx.post(TEXT_URL).respond(
        status, headers={"Location": f"{BASE_URL}/elsewhere"}, text=ANSWER_MARK
    )

    # The injected client would follow it: the request itself must forbid it.
    async with httpx.AsyncClient(follow_redirects=True) as http:
        evaluator = HttpContentEvaluator(http, BASE_URL, TIMEOUT_SECONDS)
        await assert_unavailable(evaluator, caplog)

    assert not target.called


@pytest.mark.parametrize(
    "body",
    [
        "",
        f"<html>{ANSWER_MARK}</html>",
        f'{{"verdict": "allow", "category": "{ANSWER_MARK}"',
        json.dumps(None),
        json.dumps(ANSWER_MARK),
        json.dumps([{**ALLOW, "extra": ANSWER_MARK}]),
        json.dumps({}),
        json.dumps({"category": ANSWER_MARK}),
        json.dumps({"verdict": ANSWER_MARK, "category": None}),
        json.dumps({"verdict": "ALLOW", "category": ANSWER_MARK}),
        json.dumps({"verdict": None, "category": ANSWER_MARK}),
        json.dumps({"verdict": True, "category": ANSWER_MARK}),
        json.dumps({"verdict": "allow", "extra": ANSWER_MARK}),
        json.dumps({"verdict": "allow", "category": 7, "extra": ANSWER_MARK}),
        json.dumps({"verdict": "allow", "category": [ANSWER_MARK]}),
        json.dumps({"verdict": "flagged", "category": {"name": ANSWER_MARK}}),
    ],
    ids=[
        "empty",
        "not-json",
        "truncated-json",
        "null",
        "string",
        "list",
        "empty-object",
        "no-verdict",
        "unknown-verdict",
        "uppercase-verdict",
        "null-verdict",
        "boolean-verdict",
        "no-category",
        "number-category",
        "list-category",
        "object-category",
    ],
)
@respx.mock
async def test_tg101_an_unusable_answer_is_unavailable(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture, body: str
) -> None:
    route = respx.post(TEXT_URL).respond(
        200, content=body.encode(), headers={"Content-Type": "application/json"}
    )

    await assert_unavailable(evaluator, caplog)

    assert route.call_count == 1


@pytest.mark.parametrize(
    "failure",
    [
        httpx.ConnectTimeout,
        httpx.ReadTimeout,
        httpx.WriteTimeout,
        httpx.PoolTimeout,
        httpx.ConnectError,
        httpx.ReadError,
        httpx.RemoteProtocolError,
    ],
)
@respx.mock
async def test_tg101_a_timeout_or_connection_failure_is_unavailable(
    evaluator: ContentEvaluator,
    caplog: pytest.LogCaptureFixture,
    failure: type[httpx.TransportError],
) -> None:
    # The exception message carries the marks: it must not be copied either.
    route = respx.post(TEXT_URL).mock(side_effect=failure(f"{TEXT} {ANSWER_MARK}"))

    await assert_unavailable(evaluator, caplog)

    assert route.call_count == 1


@respx.mock
async def test_tg101_an_invalid_url_is_unavailable(
    http: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    # httpx.InvalidURL does not inherit from httpx.HTTPError (TG-352).
    evaluator = HttpContentEvaluator(
        http, "http://moderation.test:not-a-port", TIMEOUT_SECONDS
    )

    await assert_unavailable(evaluator, caplog)


# --- the logs of a successful evaluation ----------------------------------------


@respx.mock
async def test_tg101_neither_the_content_nor_the_answer_is_logged(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture
) -> None:
    respx.post(TEXT_URL).respond(json={"verdict": "flagged", "category": ANSWER_MARK})

    await evaluator.evaluate_text(TEXT)

    assert TEXT not in caplog.text
    assert ANSWER_MARK not in caplog.text
