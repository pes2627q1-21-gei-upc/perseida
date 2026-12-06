"""Calendar export against PostgreSQL for real (TG-76, tasca #682).

HTTP -> router -> EventCalendarService -> SqlEventRepository -> PostgreSQL,
with the real iCalendar renderer. There is no EventService on this path, so
the external sources are never refreshed: the `get_event_service` dependency
is replaced by one that fails the test if it is ever resolved.
"""

import json
import os
import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from alembic import command
from app.application.events.calendar_service import EventCalendarService
from app.application.events.event_service import EventService
from app.infrastructure.events.calendar import IcalEventCalendarRenderer
from app.infrastructure.events.dependencies import (
    get_event_calendar_service,
    get_event_service,
)
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.persistence.config import DatabaseSettings
from app.main import create_app

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "events"
PROBLEM_JSON = "application/problem+json"
MISSING_ID = "01a19288-a3f6-7576-a37b-000000000000"


def _contract(name: str) -> dict[str, Any]:
    document: dict[str, Any] = json.loads(
        (FIXTURES / f"{name}.json").read_text(encoding="utf-8")
    )
    return document


def _row(event: dict[str, Any]) -> AstronomicalEventRow:
    location = event["location"]
    return AstronomicalEventRow(
        id=uuid.UUID(event["id"]),
        source="catalog",
        external_id=event["id"],
        title=event["title"],
        summary=event["summary"],
        category=event["category"],
        starts_at=datetime.fromisoformat(event["starts_at"]),
        ends_at=datetime.fromisoformat(event["ends_at"]),
        latitude=None if location is None else location["latitude"],
        longitude=None if location is None else location["longitude"],
        source_url=event["source_url"],
    )


def _finished() -> dict[str, Any]:
    # Ended long ago: the export has no clock and must work all the same.
    event = dict(_contract("meteor_shower"))
    event["id"] = "01a19288-a3f6-7576-a37b-111111111111"
    event["starts_at"] = "2020-08-12T00:00:00Z"
    event["ends_at"] = "2020-08-13T00:00:00Z"
    return event


def _fail_if_resolved() -> EventService:
    raise AssertionError("The calendar export must not build an EventService")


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
async def client(engine: AsyncEngine) -> AsyncIterator[AsyncClient]:
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session:
        for event in (_contract("lunar"), _contract("launch"), _finished()):
            session.add(_row(event))
        await session.commit()
    app: FastAPI = create_app()
    app.dependency_overrides[get_event_calendar_service] = lambda: EventCalendarService(
        SqlEventRepository(sessions), IcalEventCalendarRenderer()
    )
    app.dependency_overrides[get_event_service] = _fail_if_resolved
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


def _lines(response: Response) -> list[str]:
    # Unfold RFC 5545 continuation lines.
    return response.text.replace("\r\n ", "").split("\r\n")


def _value(response: Response, name: str) -> str:
    matches = [
        line.split(":", 1)[1]
        for line in _lines(response)
        if line.split(":", 1)[0].split(";")[0] == name
    ]
    assert len(matches) == 1, (name, matches)
    return matches[0]


async def test_tg76_c1_a_stored_event_is_exported_as_a_one_event_calendar(
    client: AsyncClient,
) -> None:
    event = _contract("lunar")

    response = await client.get(f"/api/events/{event['id']}/calendar.ics")

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/calendar; charset=utf-8"
    assert response.headers["content-disposition"] == (
        f'attachment; filename="perseida-{event["id"]}.ics"'
    )
    lines = _lines(response)
    assert lines[0] == "BEGIN:VCALENDAR"
    assert lines.count("BEGIN:VEVENT") == 1
    assert lines.count("END:VEVENT") == 1
    assert _value(response, "UID") == f"{event['id']}@perseida"
    assert _value(response, "SUMMARY") == event["title"]


async def test_tg76_c1_two_consecutive_requests_give_the_same_event_times(
    client: AsyncClient,
) -> None:
    path = f"/api/events/{_contract('launch')['id']}/calendar.ics"

    first = await client.get(path)
    second = await client.get(path)

    for name in ("UID", "DTSTART", "DTEND"):
        assert _value(first, name) == _value(second, name)


async def test_tg76_c1_an_event_that_already_ended_is_still_exported(
    client: AsyncClient,
) -> None:
    finished = _finished()

    response = await client.get(f"/api/events/{finished['id']}/calendar.ics")

    assert response.status_code == 200
    assert _value(response, "UID") == f"{finished['id']}@perseida"
    assert _value(response, "DTSTART") == "20200812T000000Z"
    assert _value(response, "DTEND") == "20200813T000000Z"


async def test_tg76_c2_an_unknown_event_answers_404_problem_json(
    client: AsyncClient,
) -> None:
    response = await client.get(f"/api/events/{MISSING_ID}/calendar.ics")

    assert_problem(response, 404, "EVENT_NOT_FOUND")


async def test_tg76_c2_an_id_that_is_not_a_uuid_answers_422_problem_json(
    client: AsyncClient,
) -> None:
    response = await client.get("/api/events/not-a-uuid/calendar.ics")

    assert_problem(response, 422, "VALIDATION_ERROR")


async def test_tg76_c3_the_export_does_not_refresh_the_external_sources(
    client: AsyncClient,
) -> None:
    # `get_event_service` raises if resolved (see the client fixture): a 200
    # proves the export path never builds an EventService nor calls a source.
    event = _contract("lunar")

    response = await client.get(f"/api/events/{event['id']}/calendar.ics")

    assert response.status_code == 200
