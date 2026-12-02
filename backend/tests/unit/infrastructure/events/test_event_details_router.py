"""GET /api/events/{event_id}/details (TG-55, criterion 1) with fake ports."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.application.events.event_details_service import EventDetailsService
from app.domain.events.errors import EventDetailsCategoryMismatchError
from app.domain.events.models import EventCategory
from app.domain.events.technical_data import (
    LunarTechnicalData,
    MeteorShowerTechnicalData,
    SolarEclipseLocal,
)
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.events.dependencies import get_event_details_service
from app.infrastructure.events.router import router
from tests.factories.events import make_event
from tests.fakes.event_details import (
    FakeExplanationCatalog,
    FakeLunarCalculator,
    FakeSolarEclipseLocal,
)
from tests.fakes.events import FakeEventRepository

AT = datetime(2026, 8, 12, 17, 46, tzinfo=UTC)
LAUNCH = make_event(
    AT,
    category=EventCategory.LAUNCH,
    title="Falcon 9",
    technical_data={"rocket_name": "Falcon 9 Block 5"},
)
MOON = make_event(AT, category=EventCategory.LUNAR, title="Full Moon")
SHOWER = make_event(
    AT,
    category=EventCategory.METEOR_SHOWER,
    title="Leonids 2026",
    technical_data=MeteorShowerTechnicalData(zhr=15).model_dump(mode="json"),
)
ECLIPSE = make_event(
    AT,
    category=EventCategory.SOLAR,
    title="Total Solar Eclipse of 12 August 2026",
)
LOCAL = SolarEclipseLocal(
    magnitude=1.03, obscuration=1.0, duration=timedelta(seconds=100)
)


class Fakes:
    def __init__(self) -> None:
        self.solar = FakeSolarEclipseLocal(LOCAL)
        self.explanations = FakeExplanationCatalog()
        self.service = EventDetailsService(
            FakeEventRepository([LAUNCH, MOON, SHOWER, ECLIPSE]),
            FakeLunarCalculator(LunarTechnicalData(illumination_pct=100.0)),
            self.solar,
            self.explanations,
        )


@pytest.fixture
def fakes() -> Fakes:
    return Fakes()


@pytest.fixture
async def client(fakes: Fakes) -> AsyncIterator[AsyncClient]:
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_event_details_service] = lambda: fakes.service
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http


def details_url(event_id: uuid.UUID) -> str:
    return f"/api/events/{event_id}/details"


@pytest.mark.parametrize(
    ("event", "technical_data"),
    [
        (LAUNCH, "rocket_name"),
        (MOON, "illumination_pct"),
        (SHOWER, "zhr"),
        (ECLIPSE, "eclipse_type"),
    ],
)
async def test_tg55_c1_each_category_answers_200_with_its_technical_data(
    client: AsyncClient, event: Any, technical_data: str
) -> None:
    response = await client.get(details_url(event.id))

    assert response.status_code == 200
    body = response.json()
    assert body["event_id"] == str(event.id)
    assert body["category"] == event.category.value
    assert technical_data in body["technical_data"]
    assert set(body["explanation"]) == {"title", "body"}


async def test_tg55_c1_the_language_defaults_to_english(
    client: AsyncClient, fakes: Fakes
) -> None:
    await client.get(details_url(LAUNCH.id))

    assert fakes.explanations.asked == [("launch", "en")]


@pytest.mark.parametrize("language", ["ca", "es", "en"])
async def test_tg55_c7_the_language_is_passed_to_the_explanation(
    client: AsyncClient, fakes: Fakes, language: str
) -> None:
    response = await client.get(details_url(LAUNCH.id), params={"lang": language})

    assert response.status_code == 200
    assert fakes.explanations.asked == [("launch", language)]


async def test_tg55_c6_lat_and_lon_reach_usno_and_the_local_view_is_answered(
    client: AsyncClient, fakes: Fakes
) -> None:
    response = await client.get(
        details_url(ECLIPSE.id), params={"lat": 42.5, "lon": -5.0}
    )

    assert response.json()["technical_data"]["local"]["duration"] == 100
    assert fakes.solar.calls == [(AT.date(), 42.5, -5.0)]


async def test_tg55_c6_without_lat_and_lon_there_is_no_local_view(
    client: AsyncClient,
) -> None:
    response = await client.get(details_url(ECLIPSE.id))

    assert response.json()["technical_data"]["local"] is None


async def test_tg55_c1_an_unknown_event_is_404_event_not_found(
    client: AsyncClient,
) -> None:
    response = await client.get(details_url(uuid.uuid7()))

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "EVENT_NOT_FOUND"


@pytest.mark.parametrize(
    "params",
    [
        {"lang": "fr"},
        {"lang": ""},
        {"lat": 91, "lon": 0},
        {"lat": -91, "lon": 0},
        {"lat": 0, "lon": 181},
        {"lat": 0, "lon": -181},
        {"lat": "north", "lon": 0},
        {"lat": 42.5},
        {"lon": -5.0},
    ],
)
async def test_tg55_c1_an_invalid_query_is_422_validation_error(
    client: AsyncClient, params: dict[str, Any]
) -> None:
    response = await client.get(details_url(ECLIPSE.id), params=params)

    assert response.status_code == 422
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_tg55_c1_a_malformed_id_is_422_validation_error(
    client: AsyncClient,
) -> None:
    response = await client.get("/api/events/not-a-uuid/details")

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_tg55_c1_a_category_mismatch_is_a_500_without_internal_details(
    fakes: Fakes,
) -> None:
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(router, prefix="/api")

    async def broken(*_: object, **__: object) -> None:
        raise EventDetailsCategoryMismatchError("lunar data on a launch")

    fakes.service.get = broken  # type: ignore[method-assign]
    app.dependency_overrides[get_event_details_service] = lambda: fakes.service
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        response = await http.get(details_url(LAUNCH.id))

    assert response.status_code == 500
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "INTERNAL_ERROR"
    assert "lunar" not in response.text
