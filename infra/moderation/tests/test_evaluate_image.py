"""TG-101: POST /evaluate/image."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.classifiers import UnreadableImageError
from app.main import create_app
from tests.fakes import Service, assert_problem

DEFAULT_LIMIT = 10 * 1024 * 1024


@pytest.mark.parametrize(
    ("score", "verdict"),
    [
        (0.0, "allow"),
        (0.4999, "allow"),
        (0.5, "flagged"),
        (1.0, "flagged"),
    ],
)
def test_tg101_image_verdict_with_default_threshold(
    client: TestClient, service: Service, score: float, verdict: str
) -> None:
    service.image.score = score
    data = b"\x89PNG\r\n\x00\xff raw bytes"

    response = client.post("/evaluate/image", content=data)

    assert response.status_code == 200
    assert response.json() == {"verdict": verdict, "score": score}
    assert service.image.calls == [data]


@pytest.mark.parametrize(
    ("threshold", "score", "verdict"),
    [
        ("0.8", 0.79, "allow"),
        ("0.8", 0.8, "flagged"),
        ("0", 0.0, "flagged"),
        ("1", 0.99, "allow"),
        ("1", 1.0, "flagged"),
    ],
)
def test_tg101_image_threshold_is_configurable(
    service: Service,
    monkeypatch: pytest.MonkeyPatch,
    threshold: str,
    score: float,
    verdict: str,
) -> None:
    monkeypatch.setenv("MODERATION_IMAGE_THRESHOLD", threshold)
    service.image.score = score

    with service.ready() as client:
        response = client.post("/evaluate/image", content=b"image")

    assert response.status_code == 200
    assert response.json() == {"verdict": verdict, "score": score}


@pytest.mark.parametrize("threshold", ["high", "-0.01", "1.01", "nan", "inf"])
def test_tg101_invalid_threshold_prevents_startup(
    service: Service, monkeypatch: pytest.MonkeyPatch, threshold: str
) -> None:
    monkeypatch.setenv("MODERATION_IMAGE_THRESHOLD", threshold)

    with (
        pytest.raises(ValueError),
        TestClient(
            create_app(
                text_provider=service.load_text, image_provider=service.load_image
            )
        ),
    ):
        pass


@pytest.mark.parametrize(
    ("data", "error"),
    [
        pytest.param(b"not an image", UnreadableImageError(), id="unreadable"),
        pytest.param(b"", None, id="empty-body"),
    ],
)
def test_tg101_unreadable_or_empty_image_is_400(
    client: TestClient,
    service: Service,
    data: bytes,
    error: Exception | None,
) -> None:
    service.image.error = error

    response = client.post("/evaluate/image", content=data)

    assert_problem(response, 400, "UNREADABLE_IMAGE")


def test_tg101_image_over_default_limit_is_413_without_calling_the_model(
    client: TestClient, service: Service
) -> None:
    response = client.post("/evaluate/image", content=bytes(DEFAULT_LIMIT + 1))

    assert_problem(response, 413, "IMAGE_TOO_LARGE")
    assert service.image.calls == []


def test_tg101_image_of_exactly_the_default_limit_is_evaluated(
    client: TestClient, service: Service
) -> None:
    response = client.post("/evaluate/image", content=bytes(DEFAULT_LIMIT))

    assert response.status_code == 200
    assert len(service.image.calls) == 1


@pytest.mark.parametrize("limit", ["big", "1.5", "0", "-1"])
def test_tg101_invalid_size_limit_prevents_startup(
    service: Service, monkeypatch: pytest.MonkeyPatch, limit: str
) -> None:
    monkeypatch.setenv("MODERATION_IMAGE_MAX_BYTES", limit)

    with (
        pytest.raises(ValueError),
        TestClient(
            create_app(
                text_provider=service.load_text, image_provider=service.load_image
            )
        ),
    ):
        pass


@pytest.mark.parametrize("chunked", [False, True], ids=["sized", "chunked"])
@pytest.mark.parametrize(("size", "status"), [(16, 200), (17, 413)])
def test_tg101_image_size_limit_is_configurable(
    service: Service,
    monkeypatch: pytest.MonkeyPatch,
    chunked: bool,
    size: int,
    status: int,
) -> None:
    monkeypatch.setenv("MODERATION_IMAGE_MAX_BYTES", "16")

    def chunks() -> Iterator[bytes]:
        # No Content-Length: the limit has to apply to the bytes received.
        for _ in range(size):
            yield b"x"

    with service.ready() as client:
        response = client.post(
            "/evaluate/image", content=chunks() if chunked else b"x" * size
        )

    assert response.status_code == status
    if status == 413:
        assert_problem(response, 413, "IMAGE_TOO_LARGE")
        assert service.image.calls == []
    else:
        assert service.image.calls == [b"x" * size]


@pytest.mark.parametrize("score", [float("nan"), float("inf"), -0.01, 1.01])
def test_tg101_score_out_of_range_is_500(
    client: TestClient, service: Service, score: float
) -> None:
    service.image.score = score

    response = client.post("/evaluate/image", content=b"image")

    assert_problem(response, 500, "INTERNAL_ERROR")
    assert "allow" not in response.text


def test_tg101_image_classifier_failure_is_500_without_internal_details(
    client: TestClient, service: Service
) -> None:
    service.image.error = RuntimeError("/models/internal-path failed")

    response = client.post("/evaluate/image", content=b"image")

    assert_problem(response, 500, "INTERNAL_ERROR")
    for leaked in ("internal-path", "RuntimeError", "allow"):
        assert leaked not in response.text
