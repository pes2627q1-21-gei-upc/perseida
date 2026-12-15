"""GET /api/outings/{outing_id}/calendar.ics (TG-868).

Service wired with in-memory fakes; the real auth flow, as in the router tests.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.outings.calendar_service import OutingCalendarService
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.outings.models import Outing, OutingAuthor
from app.domain.shared.location import Location
from app.domain.users.models import AccountStatus, User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.outings.calendar import IcalOutingCalendarRenderer
from app.infrastructure.outings.dependencies import get_outing_calendar_service
from app.infrastructure.outings.router import router
from app.infrastructure.users.dependencies import get_user_service
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.outings import FakeOutingRepository
from tests.fakes.users import InMemoryUserRepository

PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
NOW = datetime(2026, 11, 17, 10, 0, tzinfo=UTC)
ME = User.create(google_sub="google-123", email="ana@example.com", display_name="Ana")
AUTHOR = OutingAuthor(id=ME.id, display_name="Ana", avatar_url=None)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)


def _outing(hours: int) -> Outing:
    return Outing.create(
        author_id=ME.id,
        title=f"Sortida {hours}",
        description="",
        starts_at=NOW + timedelta(hours=hours),
        ends_at=NOW + timedelta(hours=hours + 2),
        location=MONTSEC,
        event_id=None,
        place=None,
        now=NOW,
    )


async def _client(
    repo: FakeOutingRepository,
    account: User = ME,
) -> AsyncIterator[tuple[AsyncClient, dict[str, str]]]:
    auth = AuthService(
        FakeGoogleTokenVerifier(IDENTITY),
        FakeTokenCodec(),
        InMemorySessionStore(),
        FakeAccountGateway(),
        DURATIONS,
    )
    app = FastAPI()
    app.include_router(router, prefix="/api")
    register_error_handlers(app)
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(account)
    )
    app.dependency_overrides[get_outing_calendar_service] = lambda: (
        OutingCalendarService(repo, IcalOutingCalendarRenderer(now=lambda: NOW))
    )
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


def _repo(count: int) -> tuple[FakeOutingRepository, list[Outing]]:
    outings = [_outing(hour) for hour in range(1, count + 1)]
    repo = FakeOutingRepository([AUTHOR])
    repo.outings = {outing.id: outing for outing in outings}
    return repo, outings


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


async def test_tg868_downloads_the_outing_as_a_calendar_file() -> None:
    repo, outings = _repo(1)
    url = f"/api/outings/{outings[0].id}/calendar.ics"
    async for client, auth in _client(repo):
        response = await client.get(url, headers=auth)

    assert response.status_code == 200
    assert response.headers["content-type"] == "text/calendar; charset=utf-8"
    assert response.headers["content-disposition"] == (
        f'attachment; filename="perseida-{outings[0].id}.ics"'
    )
    assert response.text.startswith("BEGIN:VCALENDAR")
    assert "SUMMARY:Sortida 1" in response.text


async def test_tg868_an_unknown_outing_is_not_found() -> None:
    repo, _ = _repo(1)
    async for client, auth in _client(repo):
        response = await client.get(
            f"/api/outings/{uuid.uuid4()}/calendar.ics", headers=auth
        )

    _assert_problem(response, 404, "OUTING_NOT_FOUND")


async def test_tg868_needs_a_session() -> None:
    repo, outings = _repo(1)
    async for client, _ in _client(repo):
        response = await client.get(f"/api/outings/{outings[0].id}/calendar.ics")

    _assert_problem(response, 401, "INVALID_SESSION")


@pytest.mark.parametrize(
    ("changes", "code"),
    [
        ({"status": AccountStatus.SUSPENDED}, "ACCOUNT_SUSPENDED"),
        ({"status": AccountStatus.BANNED}, "ACCOUNT_SUSPENDED"),
        ({"deleted_at": NOW}, "ACCOUNT_DELETED"),
    ],
)
async def test_tg868_an_unusable_account_cannot_download_it(
    changes: dict[str, Any], code: str
) -> None:
    """The access token is still valid: the account is checked, as in the detail."""
    repo, outings = _repo(1)
    url = f"/api/outings/{outings[0].id}/calendar.ics"
    async for client, auth in _client(repo, ME.model_copy(update=changes)):
        response = await client.get(url, headers=auth)

    _assert_problem(response, 403, code)
