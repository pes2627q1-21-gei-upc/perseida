"""/api/asteroids over the full app (TG-54).

create_app() with its lifespan: the JPL client it builds, get_asteroid_service
and RedisCache over Redis for real, with the JSON round trip of the cache. JPL
is simulated with respx and the real answers of the fixtures.
"""

import asyncio
import json
import os
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import pytest
import respx
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis

from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.infrastructure.asteroids.jpl_client import (
    CAD_PATH,
    JPL_API_URL,
    SENTRY_PATH,
    JplClient,
)
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions
from app.infrastructure.meeting_points.config import SpotwiseSettings
from app.infrastructure.scheduler.dependencies import get_scheduler_settings
from app.main import create_app

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="Asteroids API integration requires POSTGRES_HOST and REDIS_HOST",
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
PROBLEM_JSON = "application/problem+json"
LIST = "/api/asteroids/close-approaches"
CAD_URL = f"{JPL_API_URL}{CAD_PATH}"
SENTRY_URL = f"{JPL_API_URL}{SENTRY_PATH}"


def fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def _sentry_with_apophis() -> dict[str, Any]:
    """The Sentry fixture with a risk for the first object of the CAD one."""
    sentry: dict[str, Any] = fixture("jpl_sentry_summary.json")
    sentry["data"][0]["des"] = fixture("jpl_cad_upcoming.json")["data"][0][0]
    return sentry


@pytest.fixture
def _env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    # The lifespan also builds the auth service and the APOD settings.
    monkeypatch.setenv("GOOGLE_CLIENT_IDS", "it-client-id")
    monkeypatch.setenv("JWT_SECRET", "t" * 32)
    monkeypatch.setenv("NASA_API_KEY", "it-nasa-key")
    monkeypatch.setitem(SpotwiseSettings.model_config, "env_file", None)
    monkeypatch.delenv("SPOTWISE_API_TOKEN", raising=False)
    monkeypatch.delenv("JPL_API_URL", raising=False)
    get_scheduler_settings.cache_clear()
    yield
    get_scheduler_settings.cache_clear()


@pytest.fixture
def jpl() -> Iterator[respx.MockRouter]:
    with respx.mock(assert_all_called=False) as router:
        yield router


@pytest.fixture
async def app_client(
    _env: None, jpl: respx.MockRouter, redis: Redis
) -> AsyncIterator[tuple[FastAPI, AsyncClient]]:
    app = create_app()
    async with app.router.lifespan_context(app):
        app.state.redis = redis
        app.state.redis_subscriptions = RedisSubscriptions(redis, queue_size=100)
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield app, http


async def test_tg54_the_lifespan_builds_one_jpl_client_and_a_lock_per_source(
    app_client: tuple[FastAPI, AsyncClient],
) -> None:
    app, _ = app_client

    assert isinstance(app.state.jpl, JplClient)
    assert isinstance(app.state.asteroids_approaches_lock, asyncio.Lock)
    assert isinstance(app.state.asteroids_risks_lock, asyncio.Lock)
    assert app.state.asteroids_approaches_lock is not app.state.asteroids_risks_lock


async def test_tg54_c6_jpl_down_is_not_called_again_for_15_minutes(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter, redis: Redis
) -> None:
    _, client = app_client
    cad = jpl.get(CAD_URL).respond(500, text="<html>error</html>")
    sentry = jpl.get(SENTRY_URL).respond(500, text="<html>error</html>")

    await client.get(LIST)
    response = await client.get(LIST)

    assert response.status_code == 503
    assert cad.call_count == 1
    assert sentry.call_count == 0
    assert 890 <= await redis.ttl("cache:asteroids:unavailable:cad") <= 900


async def test_tg54_c1_c2_c5_the_list_joins_cad_and_sentry_and_is_cached(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter, redis: Redis
) -> None:
    _, client = app_client
    cad = jpl.get(CAD_URL).respond(json=fixture("jpl_cad_upcoming.json"))
    sentry = jpl.get(SENTRY_URL).respond(json=_sentry_with_apophis())

    first = await client.get(LIST)
    second = await client.get(LIST)

    assert first.status_code == 200, first.text
    body = first.json()
    assert len(body) == 23
    dates = [item["approach_at"] for item in body]
    assert dates == sorted(dates)
    risky = [item for item in body if item["impact_risk"] is not None]
    assert len(risky) == 1
    assert risky[0]["impact_risk"]["years"] == "2064-2064"
    assert second.json() == body
    assert cad.call_count == 1
    assert sentry.call_count == 1
    assert 21590 <= await redis.ttl("cache:asteroids:cad:30:0.05") <= 21600
    assert 86390 <= await redis.ttl("cache:asteroids:sentry") <= 86400
    assert 604790 <= await redis.ttl("cache:asteroids:last:cad:30:0.05") <= 604800


async def test_tg54_c3_the_detail_of_apophis(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter
) -> None:
    _, client = app_client
    cad = jpl.get(CAD_URL).respond(json=fixture("jpl_cad_apophis.json"))
    jpl.get(SENTRY_URL).respond(json=fixture("jpl_sentry_summary.json"))

    response = await client.get("/api/asteroids/99942")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["designation"] == "99942"
    assert body["absolute_magnitude"] == 19.09
    assert body["impact_risk"] is None
    assert [a["approach_at"] for a in body["approaches"]] == ["2029-04-13T21:46:00Z"]
    assert cad.calls.last.request.url.params["des"] == "99942"


async def test_tg54_c3_an_unknown_designation_is_404(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter
) -> None:
    _, client = app_client
    jpl.get(CAD_URL).respond(400, json=fixture("jpl_cad_invalid_designation.json"))
    jpl.get(SENTRY_URL).respond(json=fixture("jpl_sentry_summary.json"))

    response = await client.get("/api/asteroids/ZZZZ%20NOPE")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == ASTEROID_NOT_FOUND


async def test_tg54_c6_jpl_down_without_saved_data_is_503(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter
) -> None:
    _, client = app_client
    jpl.get(CAD_URL).respond(500, text="<html>error</html>")
    jpl.get(SENTRY_URL).respond(500, text="<html>error</html>")

    response = await client.get(LIST)

    assert response.status_code == 503
    assert response.json()["code"] == ASTEROID_DATA_UNAVAILABLE


async def test_tg54_c6_sentry_down_still_answers_the_list_without_risk(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter
) -> None:
    _, client = app_client
    jpl.get(CAD_URL).respond(json=fixture("jpl_cad_upcoming.json"))
    jpl.get(SENTRY_URL).respond(503)

    response = await client.get(LIST)

    assert response.status_code == 200
    assert all(item["impact_risk"] is None for item in response.json())


async def test_tg54_c4_an_invalid_window_is_422_without_calling_jpl(
    app_client: tuple[FastAPI, AsyncClient], jpl: respx.MockRouter
) -> None:
    _, client = app_client
    cad = jpl.get(CAD_URL).respond(json=fixture("jpl_cad_upcoming.json"))

    response = await client.get(LIST, params={"days": "61"})

    assert response.status_code == 422
    assert cad.call_count == 0
