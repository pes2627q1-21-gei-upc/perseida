"""GET /api/events/{event_id}/calendar.ics (TG-76, tasca #682).

Router only, with a fake service: the body is whatever the service returns and
the file name comes from the event id, never from the content.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.application.events.calendar_service import EventCalendarService
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.shared.errors import NotFoundError
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.events.dependencies import get_event_calendar_service
from app.infrastructure.events.router import router
from app.main import create_app

EVENT_ID = uuid.UUID("01a19288-a3f6-7576-a37b-89276502d574")
MALICIOUS_TITLE = 'x"; filename="evil.exe\r\nSet-Cookie: a=b'
BODY = (
    "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n"
    f"SUMMARY:{MALICIOUS_TITLE}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
)
PROBLEM_JSON = "application/problem+json"
PATH = "/api/events/{event_id}/calendar.ics"


class FakeCalendarService:
    """Returns ``BODY`` for the known id and raises not-found otherwise."""

    def __init__(self, known: uuid.UUID | None) -> None:
        self.known = known
        self.requested: list[uuid.UUID] = []

    async def export(self, event_id: uuid.UUID) -> str:
        self.requested.append(event_id)
        if event_id != self.known:
            raise NotFoundError(EVENT_NOT_FOUND, "Event does not exist")
        return BODY


def _app(service: FakeCalendarService) -> FastAPI:
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(router, prefix="/api")

    def _service() -> EventCalendarService:
        # The router only calls ``export``; the fake stands in for the service.
        fake: Any = service
        result: EventCalendarService = fake
        return result

    app.dependency_overrides[get_event_calendar_service] = _service
    return app


@pytest.fixture
def service() -> FakeCalendarService:
    return FakeCalendarService(EVENT_ID)


@pytest.fixture
def app(service: FakeCalendarService) -> FastAPI:
    return _app(service)


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http


async def test_tg76_c1_returns_the_service_body_without_authentication(
    client: AsyncClient, service: FakeCalendarService
) -> None:
    # No Authorization header: the export is public.
    response = await client.get(f"/api/events/{EVENT_ID}/calendar.ics")

    assert response.status_code == 200
    assert response.text == BODY
    assert service.requested == [EVENT_ID]


async def test_tg76_c1_content_type_is_text_calendar_utf8(
    client: AsyncClient,
) -> None:
    response = await client.get(f"/api/events/{EVENT_ID}/calendar.ics")

    assert response.headers["content-type"] == "text/calendar; charset=utf-8"


async def test_tg76_c1_content_disposition_is_an_attachment_named_after_the_id(
    client: AsyncClient,
) -> None:
    response = await client.get(f"/api/events/{EVENT_ID}/calendar.ics")

    assert response.headers["content-disposition"] == (
        f'attachment; filename="perseida-{EVENT_ID}.ics"'
    )


async def test_tg76_c1_the_title_never_reaches_the_file_name(
    client: AsyncClient,
) -> None:
    response = await client.get(f"/api/events/{EVENT_ID}/calendar.ics")

    disposition = response.headers["content-disposition"]
    assert "evil" not in disposition
    assert "Set-Cookie" not in response.headers
    assert disposition.count('"') == 2


async def test_tg76_c2_an_unknown_event_is_a_404_problem(
    client: AsyncClient,
) -> None:
    other = uuid.UUID("01a19288-a3f6-7576-a37b-000000000000")

    response = await client.get(f"/api/events/{other}/calendar.ics")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == "EVENT_NOT_FOUND"
    assert "content-disposition" not in response.headers


async def test_tg76_c2_an_id_that_is_not_a_uuid_is_a_422_problem(
    client: AsyncClient, service: FakeCalendarService
) -> None:
    response = await client.get("/api/events/not-a-uuid/calendar.ics")

    assert response.status_code == 422
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == "VALIDATION_ERROR"
    assert service.requested == []


def test_tg76_the_new_route_keeps_the_fixed_event_paths(app: FastAPI) -> None:
    paths = app.openapi()["paths"]

    assert "/api/events/active" in paths
    assert "/api/events/upcoming" in paths
    assert "/api/events/{event_id}/calendar.ics" in paths


async def test_tg76_active_and_upcoming_are_not_read_as_an_event_id(
    client: AsyncClient, service: FakeCalendarService
) -> None:
    # "/active/calendar.ics" is a calendar request with a bad id, not "/active".
    response = await client.get("/api/events/active/calendar.ics")

    assert response.status_code == 422
    assert service.requested == []


def test_tg76_openapi_documents_the_operation() -> None:
    # The whole app, as the published contract (like the subscriptions tests).
    operation = create_app().openapi()["paths"][PATH]["get"]

    assert operation["operationId"] == "get_event_calendar"
    assert set(operation["responses"]) >= {"200", "404", "422", "429", "500"}
    ok = operation["responses"]["200"]["content"]
    assert set(ok) == {"text/calendar"}
    assert ok["text/calendar"].get("example") or ok["text/calendar"].get("examples")
    for code in ("404", "422", "429", "500"):
        assert set(operation["responses"][code]["content"]) == {PROBLEM_JSON}, code
