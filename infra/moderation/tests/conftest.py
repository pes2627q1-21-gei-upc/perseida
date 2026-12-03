from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from tests.fakes import Service


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("MODERATION_IMAGE_THRESHOLD", raising=False)
    monkeypatch.delenv("MODERATION_IMAGE_MAX_BYTES", raising=False)


@pytest.fixture
def service() -> Service:
    return Service()


@pytest.fixture
def client(service: Service) -> Iterator[TestClient]:
    with service.ready() as test_client:
        yield test_client
