"""GET /api/observation-zones/recommended (TG-71).

Service wired with in-memory fakes and a fixed clock; the real auth flow, as in
the meeting points router tests.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.application.observation_zones.zone_recommendation_service import (
    ZoneRecommendationService,
)
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.observation_zones.errors import OBSERVATION_TIME_OUT_OF_RANGE
from app.domain.observation_zones.models import (
    CloudForecast,
    HourlyCloudCover,
    ObservationZone,
    ZoneDistance,
)
from app.domain.shared.location import Location
from app.domain.users.models import AccountStatus, User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.observation_zones import router as zones_router
from app.infrastructure.observation_zones.dependencies import (
    get_zone_recommendation_service,
)
from app.infrastructure.users.dependencies import get_user_service
from app.main import create_app
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.cache import FakeCache
from tests.fakes.observation_zones import (
    FakeCloudForecastSource,
    FakeObservationZoneRepository,
)
from tests.fakes.users import InMemoryUserRepository

PROBLEM_JSON = "application/problem+json"
PATH = "/api/observation-zones/recommended"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
ME = User.create(google_sub="google-123", email="ana@example.com", display_name="Ana")
NOW = datetime(2026, 12, 2, 18, 20, tzinfo=UTC)
BARCELONA = {"lat": "41.39", "lon": "2.17"}
MONTSEC = ObservationZone(
    id=uuid.UUID("019ad0a0-0000-7000-8000-000000000001"),
    name="Montsec",
    location=Location(latitude=42.051897, longitude=0.729644),
    bortle_class=2,
)
GARRAF = ObservationZone(
    id=uuid.UUID("019ad0a0-0000-7000-8000-000000000002"),
    name="Garraf",
    location=Location(latitude=41.3066, longitude=1.8383),
    bortle_class=5,
)


def _forecast(zone: ObservationZone, now_cover: int, later_cover: int) -> CloudForecast:
    start = NOW.replace(minute=0)
    return CloudForecast(
        location=zone.location,
        hours=[
            HourlyCloudCover(
                time=start + timedelta(hours=hour),
                cloud_cover=now_cover if hour == 0 else later_cover,
            )
            for hour in range(15 * 24)
        ],
    )


FOUND = [
    ZoneDistance(zone=GARRAF, distance_km=30.5),
    ZoneDistance(zone=MONTSEC, distance_km=80.25),
]
FORECASTS = [_forecast(GARRAF, 90, 0), _forecast(MONTSEC, 0, 100)]


async def _client(
    zones: FakeObservationZoneRepository,
    source: FakeCloudForecastSource,
    me: User = ME,
) -> AsyncIterator[tuple[AsyncClient, dict[str, str]]]:
    auth = AuthService(
        FakeGoogleTokenVerifier(IDENTITY),
        FakeTokenCodec(),
        InMemorySessionStore(),
        FakeAccountGateway(),
        DURATIONS,
    )
    app = FastAPI()
    app.include_router(zones_router.router, prefix="/api")
    register_error_handlers(app)
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(me)
    )
    sky = SkyConditionsService(source, FakeCache(), clock=lambda: NOW)
    service = ZoneRecommendationService(zones, sky)
    app.dependency_overrides[get_zone_recommendation_service] = lambda: service
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


def _fakes(
    found: list[ZoneDistance] = FOUND,
) -> tuple[FakeObservationZoneRepository, FakeCloudForecastSource]:
    return FakeObservationZoneRepository(found), FakeCloudForecastSource(FORECASTS)


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


# --- 200 ------------------------------------------------------------------------


async def test_tg71_c1_the_zones_come_ranked_with_the_eight_fields() -> None:
    zones, source = _fakes()
    async for client, auth in _client(zones, source):
        response = await client.get(PATH, params=BARCELONA, headers=auth)

    assert response.status_code == 200, response.text
    assert response.json() == [
        {
            "id": str(MONTSEC.id),
            "name": "Montsec",
            "latitude": 42.051897,
            "longitude": 0.729644,
            "distance_km": 80.25,
            "cloud_coverage": 0,
            "light_pollution": "low",
            # 0.50 * 100 + 0.35 * 87.5 + 0.15 * 19.75 = 83.5875
            "recommendation_score": 84,
        },
        {
            "id": str(GARRAF.id),
            "name": "Garraf",
            "latitude": 41.3066,
            "longitude": 1.8383,
            "distance_km": 30.5,
            "cloud_coverage": 90,
            "light_pollution": "medium",
            # 0.50 * 10 + 0.35 * 50 + 0.15 * 69.5 = 32.925
            "recommendation_score": 33,
        },
    ]
    (near,) = zones.searches
    assert near.location == Location(latitude=41.39, longitude=2.17)
    assert near.radius_km == 100
    assert source.calls == [[GARRAF.location, MONTSEC.location]]


async def test_tg71_c3_at_picks_the_cloud_cover_of_that_hour() -> None:
    zones, source = _fakes()
    at = (NOW + timedelta(days=2)).isoformat()
    async for client, auth in _client(zones, source):
        response = await client.get(
            PATH, params={**BARCELONA, "at": at, "radius_km": "200"}, headers=auth
        )

    assert response.status_code == 200, response.text
    body = response.json()
    assert [zone["name"] for zone in body] == ["Garraf", "Montsec"]
    assert [zone["cloud_coverage"] for zone in body] == [0, 100]
    assert zones.searches[0].radius_km == 200


async def test_tg71_c5_without_zones_it_is_an_empty_list_and_no_call() -> None:
    zones, source = _fakes(found=[])
    async for client, auth in _client(zones, source):
        response = await client.get(PATH, params=BARCELONA, headers=auth)

    assert response.status_code == 200
    assert response.json() == []
    assert source.calls == []


@pytest.mark.parametrize("radius", ["0.001", "500"])
async def test_tg71_c4_radius_limits_are_accepted(radius: str) -> None:
    zones, source = _fakes(found=[])
    async for client, auth in _client(zones, source):
        response = await client.get(
            PATH, params={**BARCELONA, "radius_km": radius}, headers=auth
        )

    assert response.status_code == 200


# --- 401 / 403 ------------------------------------------------------------------


async def test_tg71_c7_without_a_session_is_401_and_nothing_is_searched() -> None:
    zones, source = _fakes()
    async for client, _ in _client(zones, source):
        response = await client.get(PATH, params=BARCELONA)

    _assert_problem(response, 401, INVALID_SESSION)
    assert zones.searches == []


async def test_tg71_c7_an_invalid_token_is_401() -> None:
    zones, source = _fakes()
    async for client, _ in _client(zones, source):
        response = await client.get(
            PATH, params=BARCELONA, headers={"Authorization": "Bearer nope"}
        )

    _assert_problem(response, 401, INVALID_SESSION)


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"status": AccountStatus.SUSPENDED}, ACCOUNT_SUSPENDED),
        ({"deleted_at": datetime(2026, 10, 1, tzinfo=UTC)}, ACCOUNT_DELETED),
    ],
)
async def test_tg71_a_suspended_or_deleted_account_is_403(
    overrides: dict[str, object], code: str
) -> None:
    zones, source = _fakes()
    async for client, auth in _client(zones, source, ME.model_copy(update=overrides)):
        response = await client.get(PATH, params=BARCELONA, headers=auth)

    _assert_problem(response, 403, code)
    assert zones.searches == []


# --- 422 ------------------------------------------------------------------------


@pytest.mark.parametrize(
    "params",
    [
        {"lon": "2.17"},
        {"lat": "41.39"},
        {**BARCELONA, "lat": "90.1"},
        {**BARCELONA, "lat": "-90.1"},
        {**BARCELONA, "lon": "180.1"},
        {**BARCELONA, "lon": "-180.1"},
        {**BARCELONA, "lat": "nord"},
        {**BARCELONA, "radius_km": "0"},
        {**BARCELONA, "radius_km": "-5"},
        {**BARCELONA, "radius_km": "500.1"},
        {**BARCELONA, "at": "dema"},
    ],
    ids=[
        "no-lat",
        "no-lon",
        "lat-too-big",
        "lat-too-small",
        "lon-too-big",
        "lon-too-small",
        "lat-not-a-number",
        "radius-zero",
        "radius-negative",
        "radius-too-big",
        "at-not-a-date",
    ],
)
async def test_tg71_c4_invalid_query_is_422_with_the_field(
    params: dict[str, Any],
) -> None:
    zones, source = _fakes()
    async for client, auth in _client(zones, source):
        response = await client.get(PATH, params=params, headers=auth)

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert response.json()["errors"]
    assert zones.searches == []


@pytest.mark.parametrize(
    "at",
    [
        (NOW - timedelta(hours=2)).isoformat(),
        (NOW + timedelta(days=16)).isoformat(),
        "2026-12-03T20:00:00",
    ],
    ids=["past", "too-far", "without-time-zone"],
)
async def test_tg71_c3_at_out_of_range_is_422_without_calling_open_meteo(
    at: str,
) -> None:
    zones, source = _fakes()
    async for client, auth in _client(zones, source):
        response = await client.get(PATH, params={**BARCELONA, "at": at}, headers=auth)

    _assert_problem(response, 422, OBSERVATION_TIME_OUT_OF_RANGE)
    assert source.calls == []


# --- 503 ------------------------------------------------------------------------


async def test_tg71_c6_open_meteo_down_without_a_saved_forecast_is_503() -> None:
    zones, source = _fakes()
    source.failing = True
    async for client, auth in _client(zones, source):
        response = await client.get(PATH, params=BARCELONA, headers=auth)

    _assert_problem(response, 503, WEATHER_UNAVAILABLE)


# --- OpenAPI --------------------------------------------------------------------


def _operation() -> dict[str, Any]:
    operation: dict[str, Any] = create_app().openapi()["paths"][PATH]["get"]
    return operation


def test_tg71_c9_openapi_documents_the_parameters() -> None:
    operation = _operation()

    assert operation["operationId"] == "list_recommended_observation_zones"
    assert operation["tags"] == ["observation-zones"]
    parameters = {p["name"]: p for p in operation["parameters"]}
    assert set(parameters) == {"lat", "lon", "radius_km", "at"}
    assert parameters["lat"]["required"] and parameters["lon"]["required"]
    assert not parameters["radius_km"]["required"]
    assert not parameters["at"]["required"]


def test_tg71_c9_openapi_errors_are_problem_json_and_cite_their_codes() -> None:
    responses = _operation()["responses"]

    for code in ("401", "403", "422", "503"):
        assert set(responses[code]["content"]) == {PROBLEM_JSON}
    assert OBSERVATION_TIME_OUT_OF_RANGE in responses["422"]["description"]
    assert WEATHER_UNAVAILABLE in responses["503"]["description"]


def test_tg71_c1_openapi_every_field_is_required_and_not_nullable() -> None:
    schemas = create_app().openapi()["components"]["schemas"]
    schema = schemas["RecommendedZoneResponse"]

    assert set(schema["required"]) == {
        "id",
        "name",
        "latitude",
        "longitude",
        "distance_km",
        "cloud_coverage",
        "light_pollution",
        "recommendation_score",
    }
    assert all("anyOf" not in field for field in schema["properties"].values())
    assert schema["properties"]["recommendation_score"]["type"] == "integer"
    assert schema["properties"]["cloud_coverage"]["type"] == "integer"
