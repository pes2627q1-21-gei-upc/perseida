"""TG-101: a model output of the wrong type is an error, never a verdict."""

import logging
from typing import cast

import pytest
from httpx import Response

from app.classifiers import TextPrediction
from tests.fakes import Service, assert_problem

MARKER = "zzvalor"
NUMBER_MARKER = 987654321


def _evaluate_wrong_output(
    service: Service,
    caplog: pytest.LogCaptureFixture,
    endpoint: str,
) -> None:
    caplog.set_level(logging.DEBUG)

    # Re-raising client: an exception escaping the app would be logged by the
    # server with its traceback and the value.
    with service.ready(raise_server_exceptions=True) as client:
        caplog.clear()
        response: Response | None = None
        escaped: str | None = None
        try:
            if endpoint == "text":
                response = client.post("/evaluate/text", json={"text": "hola"})
            else:
                response = client.post("/evaluate/image", content=b"image")
        except Exception as exc:
            escaped = type(exc).__name__

    assert escaped is None, f"{escaped} escaped the app"
    assert response is not None
    assert_problem(response, 500, "INTERNAL_ERROR")
    for leaked in (MARKER, str(NUMBER_MARKER), "allow", "Traceback"):
        assert leaked not in response.text
    for leaked in (MARKER, str(NUMBER_MARKER), "Traceback"):
        assert leaked not in caplog.text
    assert all(record.exc_info is None for record in caplog.records)


@pytest.mark.parametrize(
    "score",
    [
        pytest.param(None, id="none"),
        pytest.param("0.1", id="numeric-str"),
        pytest.param(MARKER, id="str"),
        pytest.param(True, id="true"),
        pytest.param(False, id="false"),
    ],
)
def test_tg101_score_of_wrong_type_is_500(
    service: Service, caplog: pytest.LogCaptureFixture, score: object
) -> None:
    service.image.score = cast(float, score)

    _evaluate_wrong_output(service, caplog, "image")


@pytest.mark.parametrize("flagged", [False, True], ids=["not-flagged", "flagged"])
@pytest.mark.parametrize(
    "category",
    [
        pytest.param(NUMBER_MARKER, id="int"),
        pytest.param(MARKER.encode(), id="bytes"),
        pytest.param([MARKER], id="list"),
    ],
)
def test_tg101_category_of_wrong_type_is_500(
    service: Service,
    caplog: pytest.LogCaptureFixture,
    category: object,
    flagged: bool,
) -> None:
    service.text.prediction = TextPrediction(
        flagged=flagged, category=cast(str, category)
    )

    _evaluate_wrong_output(service, caplog, "text")


@pytest.mark.parametrize(
    "flagged",
    [
        pytest.param(None, id="none"),
        pytest.param(0, id="zero"),
        pytest.param(1, id="one"),
        pytest.param("", id="empty-str"),
        pytest.param(MARKER, id="str"),
    ],
)
def test_tg101_flagged_that_is_not_a_bool_is_500(
    service: Service, caplog: pytest.LogCaptureFixture, flagged: object
) -> None:
    service.text.prediction = TextPrediction(flagged=cast(bool, flagged))

    _evaluate_wrong_output(service, caplog, "text")
