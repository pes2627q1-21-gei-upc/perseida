"""TG-101: POST /evaluate/text."""

import json

import pytest
from fastapi.testclient import TestClient

from app.classifiers import TextPrediction
from tests.fakes import Service, assert_problem

MARKER = "zzmarcador"


@pytest.mark.parametrize(
    ("prediction", "expected"),
    [
        (TextPrediction(flagged=False), {"verdict": "allow", "category": None}),
        (
            TextPrediction(flagged=False, category="hate"),
            {"verdict": "allow", "category": None},
        ),
        (
            TextPrediction(flagged=True, category="hate"),
            {"verdict": "flagged", "category": "hate"},
        ),
        (TextPrediction(flagged=True), {"verdict": "flagged", "category": None}),
    ],
)
def test_tg101_text_verdict_is_200(
    client: TestClient,
    service: Service,
    prediction: TextPrediction,
    expected: dict[str, str | None],
) -> None:
    service.text.prediction = prediction

    response = client.post("/evaluate/text", json={"text": "Quina nit!"})

    assert response.status_code == 200
    assert response.json() == expected
    assert service.text.calls == ["Quina nit!"]


def test_tg101_text_of_1000_characters_is_evaluated_untrimmed(
    client: TestClient, service: Service
) -> None:
    text = " " + "à" * 998 + " "

    response = client.post("/evaluate/text", json={"text": text})

    assert response.status_code == 200
    assert service.text.calls == [text]


@pytest.mark.parametrize(
    "body",
    [
        pytest.param({"text": ""}, id="empty"),
        pytest.param({"text": " \n\t "}, id="blank"),
        pytest.param({}, id="missing"),
        pytest.param({"text": MARKER, "extra": MARKER}, id="extra-field"),
        pytest.param({"text": 123}, id="number"),
        pytest.param({"text": None}, id="null"),
        pytest.param({"text": [MARKER]}, id="list"),
        pytest.param([MARKER], id="not-an-object"),
        pytest.param({"text": MARKER + "a" * 991}, id="1001-characters"),
        pytest.param({"text": MARKER + " " * 991}, id="1001-with-trailing-spaces"),
    ],
)
def test_tg101_invalid_text_is_422_without_calling_the_model(
    client: TestClient, service: Service, body: object
) -> None:
    response = client.post(
        "/evaluate/text",
        content=json.dumps(body),
        headers={"content-type": "application/json"},
    )

    assert_problem(response, 422, "VALIDATION_ERROR")
    assert MARKER not in response.text
    assert service.text.calls == []


def test_tg101_malformed_json_is_422_without_calling_the_model(
    client: TestClient, service: Service
) -> None:
    response = client.post(
        "/evaluate/text",
        content=f'{{"text": "{MARKER}"',
        headers={"content-type": "application/json"},
    )

    assert_problem(response, 422, "VALIDATION_ERROR")
    assert MARKER not in response.text
    assert service.text.calls == []


def test_tg101_text_classifier_failure_is_500_without_internal_details(
    client: TestClient, service: Service
) -> None:
    service.text.error = RuntimeError(f"/models/internal-path failed on {MARKER}")

    response = client.post("/evaluate/text", json={"text": MARKER})

    assert_problem(response, 500, "INTERNAL_ERROR")
    for leaked in (MARKER, "internal-path", "RuntimeError", "allow"):
        assert leaked not in response.text
