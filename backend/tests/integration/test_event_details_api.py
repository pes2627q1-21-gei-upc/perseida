"""GET /api/events/{id}/details against PostgreSQL for real (TG-55, criterion 1).

The chain runs: HTTP -> router -> EventDetailsService -> SqlEventRepository ->
PostgreSQL, with the real Moon calculation, the real meteor catalog and the real
explanations. The launch is a real Launch Library 2 record and the USNO answers
are real recordings (respx); Redis is not needed (an in-memory cache).
"""

import json
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from alembic import command
from app.application.events.event_details_service import EventDetailsService
from app.infrastructure.events.dependencies import get_event_details_service
from app.infrastructure.events.explanations import JsonExplanationCatalog
from app.infrastructure.events.launch_library import (
    LAUNCH_LIBRARY_URL,
    LaunchLibraryEventSource,
)
from app.infrastructure.events.meteor_catalog import MeteorShowerCatalogSource
from app.infrastructure.events.meteor_details import CatalogMeteorShowers
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.events.skyfield_lunar import SkyfieldLunarCalculator
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.events.usno_local import USNO_LOCAL_URL, UsnoSolarEclipseLocal
from app.infrastructure.persistence.config import DatabaseSettings
from app.main import create_app
from tests.fakes.cache import FakeCache

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
PROBLEM_JSON = "application/problem+json"
ECLIPSE_DAY_ANSWER = FIXTURES / "usno_solar_eclipse_local_total_2026-08-12.json"


def _contract(name: str) -> dict[str, Any]:
    document: dict[str, Any] = json.loads(
        (FIXTURES / "events" / f"{name}.json").read_text(encoding="utf-8")
    )
    return document


def _row(event: dict[str, Any]) -> AstronomicalEventRow:
    return AstronomicalEventRow(
        id=uuid.UUID(event["id"]),
        source="catalog",
        external_id=event["id"],
        title=event["title"],
        summary=event["summary"],
        category=event["category"],
        starts_at=datetime.fromisoformat(event["starts_at"]),
        ends_at=datetime.fromisoformat(event["ends_at"]),
        latitude=None,
        longitude=None,
        source_url=event["source_url"],
    )


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.begin() as connection:
            await connection.execute(text("TRUNCATE astronomical_events CASCADE"))
        yield engine
    finally:
        async with engine.begin() as connection:
            await connection.execute(text("TRUNCATE astronomical_events CASCADE"))
        await engine.dispose()


@pytest.fixture
async def ids(engine: AsyncEngine) -> dict[str, uuid.UUID]:
    """Store one event per category; return their ids by category."""
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session:
        session.add(_row(_contract("lunar")))
        session.add(_row(_contract("solar")))
        await session.commit()
    repository = SqlEventRepository(sessions)
    async with httpx.AsyncClient() as http:
        with respx.mock:
            page = json.loads(
                (FIXTURES / "launch_library_2_upcoming_technical.json").read_text(
                    encoding="utf-8"
                )
            )
            respx.get(LAUNCH_LIBRARY_URL).respond(json=page)
            launches = await LaunchLibraryEventSource(
                http, LAUNCH_LIBRARY_URL, lambda: 0.0
            ).fetch()
    showers = await MeteorShowerCatalogSource().fetch()
    leonids = next(d for d in showers if d.external_id == "LEO-2026")
    await repository.upsert_many([launches[0], leonids])
    stored = {
        e.category.value: e.id
        for e in await repository.list_between(
            datetime(2020, 1, 1, tzinfo=UTC), datetime(2030, 1, 1, tzinfo=UTC)
        )
    }
    assert set(stored) == {"launch", "lunar", "meteor_shower", "solar"}
    return stored


@pytest.fixture
async def client(
    engine: AsyncEngine, ids: dict[str, uuid.UUID]
) -> AsyncIterator[AsyncClient]:
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    app: FastAPI = create_app()
    async with httpx.AsyncClient() as usno_http:
        service = EventDetailsService(
            SqlEventRepository(sessions),
            SkyfieldLunarCalculator(),
            CatalogMeteorShowers(MeteorShowerCatalogSource()),
            UsnoSolarEclipseLocal(usno_http, FakeCache()),
            JsonExplanationCatalog(),
        )
        app.dependency_overrides[get_event_details_service] = lambda: service
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield http


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    body = response.json()
    assert body["status"] == status
    assert body["code"] == code
    assert body["type"] and body["title"] and body["detail"]


async def test_tg55_c2_a_launch_answers_the_stored_rocket_and_mission(
    client: AsyncClient, ids: dict[str, uuid.UUID]
) -> None:
    response = await client.get(f"/api/events/{ids['launch']}/details")

    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "launch"
    assert body["event_id"] == str(ids["launch"])
    assert set(body["technical_data"]) == {
        "rocket_name",
        "rocket_family",
        "provider",
        "status",
        "mission_type",
        "orbit",
        "pad_name",
    }
    assert body["technical_data"]["rocket_name"]
    assert body["technical_data"]["provider"]


async def test_tg55_c4_the_full_moon_is_computed_at_read_time(
    client: AsyncClient, ids: dict[str, uuid.UUID]
) -> None:
    response = await client.get(
        f"/api/events/{ids['lunar']}/details", params={"lang": "ca"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "lunar"
    moon = body["technical_data"]
    assert moon["illumination_pct"] > 99
    assert 356_000 < moon["distance_km"] < 407_000
    assert 29 < moon["angular_diameter_arcmin"] < 34
    assert isinstance(moon["waxing"], bool)
    assert body["explanation"]["title"] == "La cara il·luminada de la Lluna"


async def test_tg55_c5_a_meteor_shower_answers_the_catalog_figures(
    client: AsyncClient, ids: dict[str, uuid.UUID]
) -> None:
    response = await client.get(f"/api/events/{ids['meteor_shower']}/details")

    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "meteor_shower"
    assert body["technical_data"] == {
        "zhr": 15.0,
        "peak": "2026-11-17",
        "period": {"start": "2026-11-06", "end": "2026-11-30"},
        "radiant_constellation": "Leo",
        "radiant_ra": 152.0,
        "radiant_dec": 22.0,
        "entry_velocity_km_s": 71.0,
        "population_index": 2.5,
    }


async def test_tg55_c6_a_solar_eclipse_without_a_place_has_no_local_view(
    client: AsyncClient, ids: dict[str, uuid.UUID]
) -> None:
    with respx.mock(assert_all_called=False) as usno:
        route = usno.get(USNO_LOCAL_URL)
        response = await client.get(f"/api/events/{ids['solar']}/details")

    assert response.status_code == 200
    assert response.json()["technical_data"] == {"eclipse_type": "total", "local": None}
    assert not route.called


async def test_tg55_c6_a_solar_eclipse_with_a_place_adds_the_usno_local_view(
    client: AsyncClient, ids: dict[str, uuid.UUID]
) -> None:
    answer = json.loads(ECLIPSE_DAY_ANSWER.read_text(encoding="utf-8"))
    with respx.mock as usno:
        route = usno.get(USNO_LOCAL_URL).respond(json=answer)
        response = await client.get(
            f"/api/events/{ids['solar']}/details",
            params={"lat": 42.5, "lon": -5.0, "lang": "es"},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["technical_data"]["eclipse_type"] == "total"
    local = body["technical_data"]["local"]
    assert local["magnitude"] == pytest.approx(1.015)
    assert local["obscuration"] == 1.0
    assert local["duration"] == pytest.approx(6542.6)
    assert local["max_time"] == "2026-08-12T18:29:12Z"
    assert route.calls.last.request.url.params["date"] == "2027-08-02"
    assert route.calls.last.request.url.params["coords"] == "42.50,-5.00"
    assert body["explanation"]["title"] == "El día se convierte en noche"


async def test_tg55_c8_usno_down_still_answers_200_without_local_view(
    client: AsyncClient, ids: dict[str, uuid.UUID]
) -> None:
    with respx.mock as usno:
        usno.get(USNO_LOCAL_URL).respond(503)
        response = await client.get(
            f"/api/events/{ids['solar']}/details", params={"lat": 42.5, "lon": -5.0}
        )

    assert response.status_code == 200
    assert response.json()["technical_data"] == {"eclipse_type": "total", "local": None}


async def test_tg55_c1_an_unknown_event_answers_404_problem_json(
    client: AsyncClient,
) -> None:
    response = await client.get(f"/api/events/{uuid.uuid7()}/details")

    assert_problem(response, 404, "EVENT_NOT_FOUND")


@pytest.mark.parametrize(
    "params",
    [
        {"lang": "fr"},
        {"lat": 91, "lon": 0},
        {"lat": 0, "lon": -181},
        {"lat": 42.5},
        {"lon": -5.0},
    ],
)
async def test_tg55_c1_an_invalid_query_answers_422_problem_json(
    client: AsyncClient, ids: dict[str, uuid.UUID], params: dict[str, Any]
) -> None:
    response = await client.get(f"/api/events/{ids['solar']}/details", params=params)

    assert_problem(response, 422, "VALIDATION_ERROR")


async def test_tg55_c1_a_malformed_id_answers_422_problem_json(
    client: AsyncClient,
) -> None:
    response = await client.get("/api/events/not-a-uuid/details")

    assert_problem(response, 422, "VALIDATION_ERROR")
