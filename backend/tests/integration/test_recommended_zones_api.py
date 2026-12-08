"""GET /api/observation-zones/recommended over the full app (TG-71).

create_app() with its lifespan: the Open-Meteo client it builds, the zone
repository over PostgreSQL/PostGIS for real and the Redis cache. Open-Meteo and
Google are simulated with respx; zones, users and sessions live in a rolled-back
transaction and a test Redis database, as in the meeting points API tests.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.domain.observation_zones.errors import OBSERVATION_TIME_OUT_OF_RANGE
from app.domain.observation_zones.models import ObservationZone
from app.infrastructure.auth.google_verifier import (
    GOOGLE_CERTS_URL,
    GoogleJwksVerifier,
)
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions
from app.infrastructure.meeting_points.config import SpotwiseSettings
from app.infrastructure.observation_zones.load_zones import load_zones
from app.infrastructure.observation_zones.open_meteo import OPEN_METEO_URL
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.scheduler.dependencies import get_scheduler_settings
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.dependencies import build_user_service
from app.main import create_app
from tests.factories.google import CLIENT_ID, KEY, jwk, token
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="Recommended zones API integration requires POSTGRES_HOST and REDIS_HOST",
)

PROBLEM_JSON = "application/problem+json"
PATH = "/api/observation-zones/recommended"
# Barcelona: Garraf is about 32 km away and Montsec about 150 km.
BARCELONA = {"lat": "41.3874", "lon": "2.1686"}
MONTSEC = ObservationZone.create(
    name="Montsec", latitude=42.051897, longitude=0.729644, bortle_class=2
)
GARRAF = ObservationZone.create(
    name="Garraf", latitude=41.3066, longitude=1.8383, bortle_class=5
)


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_schema_at_head: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
def _env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    # The lifespan also builds the auth service and the APOD settings.
    monkeypatch.setenv("GOOGLE_CLIENT_IDS", CLIENT_ID)
    monkeypatch.setenv("JWT_SECRET", "t" * 32)
    monkeypatch.setenv("NASA_API_KEY", "it-nasa-key")
    monkeypatch.setitem(SpotwiseSettings.model_config, "env_file", None)
    monkeypatch.delenv("SPOTWISE_API_TOKEN", raising=False)
    get_scheduler_settings.cache_clear()
    yield
    get_scheduler_settings.cache_clear()


@pytest.fixture
def mocked() -> Iterator[respx.MockRouter]:
    with respx.mock(assert_all_called=False) as router:
        router.get(GOOGLE_CERTS_URL).respond(json={"keys": [jwk(KEY, "k1")]})
        yield router


@pytest.fixture
async def connection() -> AsyncIterator[AsyncConnection]:
    """Only Montsec and Garraf, inside a transaction rolled back after the test."""
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                await connection.execute(text("DELETE FROM observation_zones"))
                await load_zones(connection, [MONTSEC, GARRAF])
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
async def app_client(
    _env: None,
    mocked: respx.MockRouter,
    connection: AsyncConnection,
    redis: Redis,
) -> AsyncIterator[AsyncClient]:
    """The app after its lifespan; zones, users, sessions and cache on the test
    stores, and no forecast saved by another test."""
    async for key in redis.scan_iter(match="*weather:*"):
        await redis.delete(key)
    factory = async_sessionmaker(
        bind=connection,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )
    app: FastAPI = create_app()
    async with app.router.lifespan_context(app), httpx.AsyncClient() as google:
        users = build_user_service(factory)
        app.state.session_factory = factory
        app.state.user_service = users
        app.state.redis = redis
        app.state.redis_subscriptions = RedisSubscriptions(redis, queue_size=100)
        app.state.auth_service = AuthService(
            GoogleJwksVerifier(google, [CLIENT_ID]),
            JwtTokenCodec("i" * 40),
            RedisSessionStore(redis, RedisPubSub(redis)),
            UserAccountGateway(users),
            SessionDurations(access_seconds=900, refresh_seconds=2_592_000),
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield http


async def _login(client: AsyncClient) -> dict[str, str]:
    sub = f"it-zones-{uuid.uuid4().hex}"
    id_token = token(sub=sub, email=f"{sub}@example.test", name="Anna")
    response = await client.post("/api/auth/google", json={"id_token": id_token})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _forecast(cover: int) -> dict[str, Any]:
    """An Open-Meteo answer for one place: ``cover`` % from today 00:00 UTC."""
    today = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    hours = [today + timedelta(hours=hour) for hour in range(16 * 24)]
    return {
        "utc_offset_seconds": 0,
        "hourly": {
            "time": [hour.strftime("%Y-%m-%dT%H:%M") for hour in hours],
            "cloud_cover": [cover] * len(hours),
        },
    }


async def test_tg71_c1_c8_the_zones_come_ranked_from_postgis_and_one_call(
    app_client: AsyncClient, mocked: respx.MockRouter
) -> None:
    # Nearest first, as find_within returns them: Garraf, then Montsec.
    route = mocked.get(OPEN_METEO_URL).respond(json=[_forecast(80), _forecast(0)])
    headers = await _login(app_client)

    response = await app_client.get(
        PATH, params={**BARCELONA, "radius_km": "200"}, headers=headers
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert [zone["name"] for zone in body] == ["Montsec", "Garraf"]
    montsec, garraf = body
    assert montsec["id"] == str(MONTSEC.id)
    assert montsec["cloud_coverage"] == 0
    assert montsec["light_pollution"] == "low"
    assert garraf["cloud_coverage"] == 80
    assert garraf["light_pollution"] == "medium"
    assert 25 < garraf["distance_km"] < montsec["distance_km"] < 200
    assert all(None not in zone.values() for zone in body)
    assert route.call_count == 1
    assert route.calls.last.request.url.params["latitude"] == "41.3066,42.051897"


async def test_tg71_a_second_request_answers_from_redis(
    app_client: AsyncClient, mocked: respx.MockRouter
) -> None:
    route = mocked.get(OPEN_METEO_URL).respond(json=[_forecast(80), _forecast(0)])
    headers = await _login(app_client)
    params = {**BARCELONA, "radius_km": "200"}
    first = await app_client.get(PATH, params=params, headers=headers)

    second = await app_client.get(PATH, params=params, headers=headers)

    assert second.status_code == 200
    assert second.json() == first.json()
    assert route.call_count == 1


async def test_tg71_c5_without_zones_in_the_radius_it_is_empty_and_no_call(
    app_client: AsyncClient, mocked: respx.MockRouter
) -> None:
    route = mocked.get(OPEN_METEO_URL).respond(json=[])
    headers = await _login(app_client)

    # Madrid: no zone within 100 km.
    response = await app_client.get(
        PATH, params={"lat": "40.4168", "lon": "-3.7038"}, headers=headers
    )

    assert response.status_code == 200
    assert response.json() == []
    assert route.call_count == 0


async def test_tg71_c6_open_meteo_down_without_a_saved_forecast_is_503(
    app_client: AsyncClient, mocked: respx.MockRouter
) -> None:
    mocked.get(OPEN_METEO_URL).respond(500, text="<html>error</html>")
    headers = await _login(app_client)

    response = await app_client.get(PATH, params=BARCELONA, headers=headers)

    assert response.status_code == 503
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == WEATHER_UNAVAILABLE


async def test_tg71_c3_at_out_of_range_is_422_without_calling_open_meteo(
    app_client: AsyncClient, mocked: respx.MockRouter
) -> None:
    route = mocked.get(OPEN_METEO_URL).respond(json=[_forecast(0)])
    headers = await _login(app_client)
    at = (datetime.now(UTC) + timedelta(days=20)).isoformat()

    response = await app_client.get(
        PATH, params={**BARCELONA, "at": at}, headers=headers
    )

    assert response.status_code == 422
    assert response.json()["code"] == OBSERVATION_TIME_OUT_OF_RANGE
    assert route.call_count == 0


async def test_tg71_c7_without_a_session_is_401(app_client: AsyncClient) -> None:
    response = await app_client.get(PATH, params=BARCELONA)

    assert response.status_code == 401
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
