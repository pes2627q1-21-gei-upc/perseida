"""HttpContentEvaluator.evaluate_image against a simulated service (respx), TG-101.

Contract: ``infra/moderation/app`` and the vault note
arquitectura/components/moderation.md. The service reads the raw body and asks
for no particular Content-Type, so none is asserted.
"""

import json
import logging
from collections.abc import AsyncIterator

import httpx
import pytest
import respx

from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import ImageEvaluation, Verdict
from app.domain.moderation.ports import ContentEvaluator
from app.domain.shared.errors import ValidationError
from app.infrastructure.moderation.client import HttpContentEvaluator
from tests.integration.test_moderation_client import (
    ANSWER_MARK,
    BASE_URL,
    TIMEOUT_SECONDS,
    assert_nothing_leaks,
)

IMAGE_URL = f"{BASE_URL}/evaluate/image"
IMAGE_MARK = "synthetic-image-tg101"
IMAGE = IMAGE_MARK.encode()
ALLOW = {"verdict": "allow", "score": 0.1}


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient() as client:
        yield client


@pytest.fixture
def evaluator(http: httpx.AsyncClient) -> ContentEvaluator:
    return HttpContentEvaluator(http, BASE_URL, TIMEOUT_SECONDS)


@pytest.fixture(autouse=True)
def _capture_every_log(caplog: pytest.LogCaptureFixture) -> None:
    for name in (None, "httpx", "httpcore", "app"):
        caplog.set_level(logging.DEBUG, logger=name)


# --- the request ----------------------------------------------------------------


@pytest.mark.parametrize(
    "image",
    [b"\x89PNG\r\n\x1a\n\x00\xff", b"", b"not an image", b"\x00" * (10485760 + 1)],
    ids=["binary", "empty", "unknown-format", "over-the-service-limit"],
)
@respx.mock
async def test_tg101_the_image_is_posted_raw_and_the_service_judges_it(
    evaluator: ContentEvaluator, image: bytes
) -> None:
    route = respx.post(IMAGE_URL).respond(json=ALLOW)

    await evaluator.evaluate_image(image)

    assert route.call_count == 1
    assert route.calls.last.request.content == image


@respx.mock
async def test_tg101_the_image_url_does_not_double_the_slash(
    http: httpx.AsyncClient,
) -> None:
    route = respx.post(url__regex=r".*").respond(json=ALLOW)
    evaluator = HttpContentEvaluator(http, f"{BASE_URL}/", TIMEOUT_SECONDS)

    await evaluator.evaluate_image(IMAGE)

    assert str(route.calls.last.request.url) == IMAGE_URL


@respx.mock
async def test_tg101_the_same_image_is_evaluated_every_time(
    evaluator: ContentEvaluator,
) -> None:
    route = respx.post(IMAGE_URL).mock(
        side_effect=[
            httpx.Response(200, json=ALLOW),
            httpx.Response(200, json={"verdict": "flagged", "score": 0.9}),
        ]
    )

    first = await evaluator.evaluate_image(IMAGE)
    second = await evaluator.evaluate_image(IMAGE)

    assert (first.verdict, second.verdict) == (Verdict.ALLOW, Verdict.FLAGGED)
    assert route.call_count == 2


# --- a valid answer -------------------------------------------------------------


@pytest.mark.parametrize(
    ("answer", "expected"),
    [
        (ALLOW, ImageEvaluation(verdict=Verdict.ALLOW, score=0.1)),
        (
            {"verdict": "flagged", "score": 0.9, "extra": ANSWER_MARK},
            ImageEvaluation(verdict=Verdict.FLAGGED, score=0.9),
        ),
        # JSON integers are numbers too, and both ends are in the range.
        (
            {"verdict": "allow", "score": 0},
            ImageEvaluation(verdict=Verdict.ALLOW, score=0.0),
        ),
        (
            {"verdict": "flagged", "score": 1},
            ImageEvaluation(verdict=Verdict.FLAGGED, score=1.0),
        ),
    ],
    ids=["allow", "flagged-extra-fields", "zero", "one"],
)
@respx.mock
async def test_tg101_converts_the_image_answer(
    evaluator: ContentEvaluator,
    answer: dict[str, object],
    expected: ImageEvaluation,
) -> None:
    respx.post(IMAGE_URL).respond(json=answer)

    assert await evaluator.evaluate_image(IMAGE) == expected


@respx.mock
async def test_tg101_neither_the_image_nor_the_answer_is_logged(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture
) -> None:
    respx.post(IMAGE_URL).respond(json={**ALLOW, "extra": ANSWER_MARK})

    await evaluator.evaluate_image(IMAGE)

    logged = "\n".join(
        [caplog.text, *(repr(record.__dict__) for record in caplog.records)]
    )
    assert IMAGE_MARK not in logged
    assert ANSWER_MARK not in logged


# --- errors ---------------------------------------------------------------------


@pytest.mark.parametrize("status", [400, 413, 422])
@respx.mock
async def test_tg101_a_rejected_image_is_a_validation_error(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture, status: int
) -> None:
    route = respx.post(IMAGE_URL).respond(status, json={**ALLOW, "detail": ANSWER_MARK})

    with pytest.raises(ValidationError) as raised:
        await evaluator.evaluate_image(IMAGE)

    assert raised.value.code == MODERATION_REJECTED_INPUT
    assert route.call_count == 1
    assert_nothing_leaks(raised.value, caplog, (IMAGE_MARK,))


async def assert_image_unavailable(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture
) -> None:
    with pytest.raises(ExternalServiceError) as raised:
        await evaluator.evaluate_image(IMAGE)

    assert raised.value.code == MODERATION_UNAVAILABLE
    assert_nothing_leaks(raised.value, caplog, (IMAGE_MARK,))


@pytest.mark.parametrize("status", [201, 204, 404, 415, 429, 500, 503])
@respx.mock
async def test_tg101_any_other_image_status_is_unavailable(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture, status: int
) -> None:
    route = respx.post(IMAGE_URL).respond(status, json={**ALLOW, "extra": ANSWER_MARK})

    await assert_image_unavailable(evaluator, caplog)

    assert route.call_count == 1


@pytest.mark.parametrize("status", [302, 307])
@respx.mock
async def test_tg101_an_image_redirect_is_not_followed(
    caplog: pytest.LogCaptureFixture, status: int
) -> None:
    target = respx.route(url=f"{BASE_URL}/elsewhere").respond(json=ALLOW)
    respx.post(IMAGE_URL).respond(
        status, headers={"Location": f"{BASE_URL}/elsewhere"}, text=ANSWER_MARK
    )

    # The injected client would follow it: the request itself must forbid it.
    async with httpx.AsyncClient(follow_redirects=True) as http:
        evaluator = HttpContentEvaluator(http, BASE_URL, TIMEOUT_SECONDS)
        await assert_image_unavailable(evaluator, caplog)

    assert not target.called


def _scored(score: str) -> str:
    """A body whose only fault is ``score``, written as raw JSON."""
    return f'{{"verdict": "allow", "score": {score}, "extra": "{ANSWER_MARK}"}}'


@pytest.mark.parametrize(
    "body",
    [
        "",
        f"<html>{ANSWER_MARK}</html>",
        json.dumps([{**ALLOW, "extra": ANSWER_MARK}]),
        json.dumps({"score": 0.1, "extra": ANSWER_MARK}),
        json.dumps({"verdict": ANSWER_MARK, "score": 0.1}),
        json.dumps({"verdict": "allow", "extra": ANSWER_MARK}),
        _scored("null"),
        _scored("true"),
        _scored("false"),
        _scored('"0.1"'),
        _scored(f'"{ANSWER_MARK}"'),
        _scored("[0.1]"),
        _scored("-0.001"),
        _scored("1.001"),
        _scored("NaN"),
        _scored("Infinity"),
        _scored("-Infinity"),
        _scored("1e999"),
    ],
    ids=[
        "empty",
        "not-json",
        "list",
        "no-verdict",
        "unknown-verdict",
        "no-score",
        "null-score",
        "true-score",
        "false-score",
        "numeric-string-score",
        "text-score",
        "list-score",
        "below-range-score",
        "above-range-score",
        "nan-score",
        "inf-score",
        "minus-inf-score",
        "overflowing-score",
    ],
)
@respx.mock
async def test_tg101_an_unusable_image_answer_is_unavailable(
    evaluator: ContentEvaluator, caplog: pytest.LogCaptureFixture, body: str
) -> None:
    route = respx.post(IMAGE_URL).respond(
        200, content=body.encode(), headers={"Content-Type": "application/json"}
    )

    await assert_image_unavailable(evaluator, caplog)

    assert route.call_count == 1


@pytest.mark.parametrize(
    "failure", [httpx.ReadTimeout, httpx.WriteTimeout, httpx.ConnectError]
)
@respx.mock
async def test_tg101_an_image_transport_failure_is_unavailable(
    evaluator: ContentEvaluator,
    caplog: pytest.LogCaptureFixture,
    failure: type[httpx.TransportError],
) -> None:
    route = respx.post(IMAGE_URL).mock(
        side_effect=failure(f"{IMAGE_MARK} {ANSWER_MARK}")
    )

    await assert_image_unavailable(evaluator, caplog)

    assert route.call_count == 1


async def test_tg101_an_invalid_url_is_unavailable_for_an_image(
    http: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    evaluator = HttpContentEvaluator(
        http, "http://moderation.test:not-a-port", TIMEOUT_SECONDS
    )

    await assert_image_unavailable(evaluator, caplog)
