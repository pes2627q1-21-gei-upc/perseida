from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from tests.fakes import Service


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("MODERATION_IMAGE_THRESHOLD", raising=False)
    monkeypatch.delenv("MODERATION_IMAGE_MAX_BYTES", raising=False)
    monkeypatch.delenv("MODERATION_LLAMA_SERVER_BIN", raising=False)
    monkeypatch.delenv("MODERATION_TEXT_MODEL_PATH", raising=False)
    monkeypatch.delenv("MODERATION_IMAGE_MODEL_DIR", raising=False)


@pytest.fixture
def survive_load_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """For tests running real classifiers in process: a broken one must fail the
    test, not end the whole test session through ``os._exit``."""
    monkeypatch.setattr("app.loading.os._exit", lambda _: None)


@pytest.fixture
def service() -> Service:
    return Service()


@pytest.fixture
def client(service: Service) -> Iterator[TestClient]:
    with service.ready() as test_client:
        yield test_client
