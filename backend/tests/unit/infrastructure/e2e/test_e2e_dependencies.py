"""TG-361: the test login service is a singleton built in the lifespan (ADR-0017)."""

from typing import Any, cast

from fastapi import FastAPI
from starlette.requests import HTTPConnection

from app.infrastructure.e2e.dependencies import get_test_login_service


def test_tg361_get_test_login_service_returns_the_one_built_in_the_lifespan() -> None:
    app = FastAPI()
    service = object()
    app.state.test_login_service = service
    conn = cast(Any, type("Conn", (), {"app": app})())

    assert get_test_login_service(cast(HTTPConnection, conn)) is service
    assert get_test_login_service(cast(HTTPConnection, conn)) is service
