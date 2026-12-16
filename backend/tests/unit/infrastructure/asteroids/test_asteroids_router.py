"""GET /api/asteroids/close-approaches and /api/asteroids/{designation} (TG-54).

Service wired with in-memory fakes; the endpoints are public.
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.asteroids.asteroid_service import AsteroidService
from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.domain.asteroids.models import AU_KM, CloseApproach, ImpactRisk
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.asteroids import router as asteroids_router
from app.infrastructure.asteroids.dependencies import get_asteroid_service
from app.main import create_app
from tests.fakes.asteroids import FakeCloseApproachSource, FakeImpactRiskSource
from tests.fakes.cache import FakeCache

PROBLEM_JSON = "application/problem+json"
LIST = "/api/asteroids/close-approaches"
APOPHIS = CloseApproach(
    designation="99942",
    approach_at=datetime(2029, 4, 13, 21, 46, tzinfo=UTC),
    distance_au=0.000254,
    distance_min_au=0.00025,
    distance_max_au=0.00026,
    velocity_km_s=7.42,
    absolute_magnitude=19.09,
)
WZ4 = CloseApproach(
    designation="2026 WZ4",
    approach_at=datetime(2026, 12, 4, 23, 0, tzinfo=UTC),
    distance_au=0.0013,
    distance_min_au=0.0012,
    distance_max_au=0.0014,
    velocity_km_s=12.15,
    absolute_magnitude=None,
)
RISK = ImpactRisk(
    designation="99942",
    impact_probability=1e-5,
    palermo_cumulative=-3.0,
    palermo_max=-3.2,
    torino_max=0,
    potential_impacts=4,
    years="2060-2100",
    diameter_km=0.34,
)


async def _client(
    approaches: FakeCloseApproachSource, risks: FakeImpactRiskSource
) -> AsyncIterator[AsyncClient]:
    app = FastAPI()
    app.include_router(asteroids_router.router, prefix="/api")
    register_error_handlers(app)
    service = AsteroidService(approaches, risks, FakeCache())
    app.dependency_overrides[get_asteroid_service] = lambda: service
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http


def _fakes() -> tuple[FakeCloseApproachSource, FakeImpactRiskSource]:
    return FakeCloseApproachSource([APOPHIS, WZ4]), FakeImpactRiskSource([RISK])


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


def _approach_json(approach: CloseApproach) -> dict[str, Any]:
    return {
        "designation": approach.designation,
        "approach_at": approach.approach_at.isoformat().replace("+00:00", "Z"),
        "distance_km": pytest.approx(approach.distance_au * AU_KM),
        "distance_min_km": pytest.approx(approach.distance_min_au * AU_KM),
        "distance_max_km": pytest.approx(approach.distance_max_au * AU_KM),
        "distance_lunar": pytest.approx(approach.distance_au * AU_KM / 384_400),
        "velocity_km_s": approach.velocity_km_s,
        "absolute_magnitude": approach.absolute_magnitude,
    }


RISK_JSON = {
    "impact_probability": 1e-5,
    "palermo_cumulative": -3.0,
    "palermo_max": -3.2,
    "torino_max": 0,
    "potential_impacts": 4,
    "years": "2060-2100",
    "diameter_km": 0.34,
}


# --- List -----------------------------------------------------------------------


async def test_tg54_c1_c2_the_list_has_every_field_by_date_with_its_risk() -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get(LIST)

    assert response.status_code == 200, response.text
    assert response.json() == [
        {**_approach_json(WZ4), "impact_risk": None},
        {**_approach_json(APOPHIS), "impact_risk": RISK_JSON},
    ]
    assert approaches.calls == [("upcoming", 30, 0.05)]


async def test_tg54_c1_the_window_comes_from_the_query() -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get(LIST, params={"days": "60", "max_dist_au": "0.2"})

    assert response.status_code == 200
    assert approaches.calls == [("upcoming", 60, 0.2)]


@pytest.mark.parametrize(
    "params",
    [
        {"days": "0"},
        {"days": "61"},
        {"days": "1.5"},
        {"max_dist_au": "0"},
        {"max_dist_au": "-0.1"},
        {"max_dist_au": "0.21"},
        {"max_dist_au": "lluny"},
    ],
    ids=["days-0", "days-61", "days-decimal", "dist-0", "dist-neg", "dist-big", "nan"],
)
async def test_tg54_c4_an_invalid_window_is_422_without_calling_jpl(
    params: dict[str, str],
) -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get(LIST, params=params)

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert response.json()["errors"]
    assert approaches.calls == []
    assert risks.calls == 0


async def test_tg54_c6_jpl_down_without_saved_data_is_503() -> None:
    approaches, risks = _fakes()
    approaches.failing = True
    async for client in _client(approaches, risks):
        response = await client.get(LIST)

    _assert_problem(response, 503, ASTEROID_DATA_UNAVAILABLE)


# --- Detail ---------------------------------------------------------------------


async def test_tg54_c3_the_detail_has_the_risk_and_the_approaches() -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get("/api/asteroids/99942")

    assert response.status_code == 200, response.text
    assert response.json() == {
        "designation": "99942",
        "absolute_magnitude": 19.09,
        "impact_risk": RISK_JSON,
        "approaches": [_approach_json(APOPHIS)],
    }


async def test_tg54_c3_a_designation_with_a_space_goes_encoded() -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get("/api/asteroids/2026%20WZ4")

    assert response.status_code == 200, response.text
    assert response.json()["designation"] == "2026 WZ4"
    assert response.json()["impact_risk"] is None
    assert approaches.calls == [("of", "2026 WZ4", 10, 0.2)]


async def test_tg54_c3_an_unknown_designation_is_404() -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get("/api/asteroids/UNKNOWN")

    _assert_problem(response, 404, ASTEROID_NOT_FOUND)


async def test_tg54_c4_a_too_long_designation_is_422_without_calling_jpl() -> None:
    approaches, risks = _fakes()
    async for client in _client(approaches, risks):
        response = await client.get(f"/api/asteroids/{'A' * 65}")

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert approaches.calls == []


# --- OpenAPI --------------------------------------------------------------------


def _paths() -> dict[str, Any]:
    paths: dict[str, Any] = create_app().openapi()["paths"]
    return paths


def test_tg54_c8_openapi_documents_both_operations_and_their_errors() -> None:
    paths = _paths()
    listing = paths[LIST]["get"]
    detail = paths["/api/asteroids/{designation}"]["get"]

    assert listing["operationId"] == "list_close_approaches"
    assert detail["operationId"] == "get_asteroid"
    assert listing["tags"] == detail["tags"] == ["asteroids"]
    assert {p["name"] for p in listing["parameters"]} == {"days", "max_dist_au"}
    for code in ("422", "429", "503"):
        assert set(listing["responses"][code]["content"]) == {PROBLEM_JSON}
    for code in ("404", "422", "429", "503"):
        assert set(detail["responses"][code]["content"]) == {PROBLEM_JSON}
    assert ASTEROID_DATA_UNAVAILABLE in listing["responses"]["503"]["description"]
    assert ASTEROID_NOT_FOUND in detail["responses"]["404"]["description"]
    assert "example" in listing["responses"]["200"]["content"]["application/json"]
    assert "example" in detail["responses"]["200"]["content"]["application/json"]


def test_tg54_c8_the_endpoints_are_public() -> None:
    paths = _paths()

    assert "security" not in paths[LIST]["get"]
    assert "401" not in paths[LIST]["get"]["responses"]
