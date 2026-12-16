"""GET /api/outings paginated by keyset cursor (TG-644).

Service wired with in-memory fakes; the real auth flow, as in the posts router tests.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.outings.outing_service import OutingService
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.outings.models import Outing, OutingAuthor
from app.domain.shared.location import Location
from app.domain.users.models import User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.outings.dependencies import get_outing_service
from app.infrastructure.outings.router import router
from app.infrastructure.users.dependencies import get_user_service
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.events import FakeEventRepository
from tests.fakes.outings import FakeOutingParticipants, FakeOutingRepository
from tests.fakes.pubsub import FakePubSub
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
        InMemoryUserRepository(ME)
    )
    app.dependency_overrides[get_outing_service] = lambda: OutingService(
        repo,
        FakeEventRepository([]),
        lambda: NOW,
        participants=FakeOutingParticipants(),
        pubsub=FakePubSub(),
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


async def test_list_answers_an_object_with_outings_and_next_cursor() -> None:
    # TG-644: la resposta és {outings, next_cursor}, no una llista
    repo, outings = _repo(2)
    async for client, auth in _client(repo):
        response = await client.get("/api/outings", headers=auth)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"outings", "next_cursor"}
    assert [item["id"] for item in body["outings"]] == [str(o.id) for o in outings]
    assert body["next_cursor"] is None


async def test_list_is_paginated_by_limit_and_cursor() -> None:
    # TG-644: limit + cursor recorren totes les sortides un cop
    repo, outings = _repo(5)
    seen: list[str] = []
    async for client, auth in _client(repo):
        params: dict[str, str | int] = {"limit": 2}
        for _ in range(5):
            response = await client.get("/api/outings", params=params, headers=auth)
            assert response.status_code == 200
            body = response.json()
            assert len(body["outings"]) <= 2
            seen += [item["id"] for item in body["outings"]]
            if body["next_cursor"] is None:
                break
            params = {"limit": 2, "cursor": body["next_cursor"]}

    assert seen == [str(outing.id) for outing in outings]


async def test_list_default_limit_is_20() -> None:
    # TG-644: sense `limit`, 20 per pàgina
    repo, _ = _repo(21)
    async for client, auth in _client(repo):
        response = await client.get("/api/outings", headers=auth)

    assert len(response.json()["outings"]) == 20
    assert response.json()["next_cursor"] is not None


@pytest.mark.parametrize("limit", [0, 51, -1])
async def test_list_with_a_limit_out_of_range_is_422(limit: int) -> None:
    # TG-644: limit acotat (1-50)
    repo, _ = _repo(1)
    async for client, auth in _client(repo):
        response = await client.get(
            "/api/outings", params={"limit": limit}, headers=auth
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")


async def test_list_accepts_the_limits_of_the_range() -> None:
    # TG-644: 1 i 50 són vàlids
    repo, _ = _repo(1)
    async for client, auth in _client(repo):
        low = await client.get("/api/outings", params={"limit": 1}, headers=auth)
        high = await client.get("/api/outings", params={"limit": 50}, headers=auth)

    assert low.status_code == 200
    assert high.status_code == 200


async def test_list_with_an_invalid_cursor_is_422() -> None:
    # TG-644: cursor opac invàlid
    repo, _ = _repo(1)
    async for client, auth in _client(repo):
        response = await client.get(
            "/api/outings", params={"cursor": "not-a-cursor"}, headers=auth
        )

    _assert_problem(response, 422, "INVALID_CURSOR")


async def test_list_cursor_keeps_the_mine_and_event_filters() -> None:
    # TG-644: el cursor es pot combinar amb els filtres existents
    repo, outings = _repo(3)
    async for client, auth in _client(repo):
        first = await client.get(
            "/api/outings", params={"mine": "true", "limit": 2}, headers=auth
        )
        second = await client.get(
            "/api/outings",
            params={
                "mine": "true",
                "limit": 2,
                "cursor": first.json()["next_cursor"],
            },
            headers=auth,
        )
        other = await client.get(
            "/api/outings", params={"event_id": str(uuid.uuid7())}, headers=auth
        )

    assert [item["id"] for item in second.json()["outings"]] == [str(outings[2].id)]
    assert other.json() == {"outings": [], "next_cursor": None}
