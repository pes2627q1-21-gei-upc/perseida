"""GET /api/admin/metrics and /api/admin/events (TG-79 criteris 1, 2 i 3)."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.shared.error_codes import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    DATABASE_UNAVAILABLE,
    INSUFFICIENT_ROLE,
)
from app.application.supervision.supervision_service import SupervisionService
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.shared.account import AccountStatus
from app.domain.supervision.errors import (
    SUPERVISION_INVALID_CURSOR,
    SUPERVISION_INVALID_RANGE,
)
from app.domain.supervision.models import EventFilter, SupervisedEvent
from app.domain.users.models import Role, User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.supervision.dependencies import get_supervision_service
from app.infrastructure.supervision.router import router
from app.infrastructure.users.dependencies import get_user_service
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.cache import FakeCache
from tests.fakes.supervision import FakeSupervisionRepository
from tests.fakes.users import InMemoryUserRepository

METRICS = "/api/admin/metrics"
EVENTS = "/api/admin/events"
PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
NOW = datetime(2026, 12, 1, 18, 30, tzinfo=UTC)

EVENT = SupervisedEvent(
    id=uuid.uuid7(),
    title="Gemínides",
    category="meteor_shower",
    source="catalog",
    starts_at=NOW + timedelta(days=13),
    ends_at=NOW + timedelta(days=14),
    subscriptions=4,
    posts=2,
    outings=1,
)
EVENT_FIELDS = {
    "id",
    "title",
    "category",
    "source",
    "starts_at",
    "ends_at",
    "subscriptions",
    "posts",
    "outings",
}


def _user(role: Role) -> User:
    user = User.create(google_sub="google-123", email="ana@example.com")
    return user.model_copy(update={"role": role})


async def _client(
    role: Role, repo: FakeSupervisionRepository, *, user: User | None = None
) -> AsyncIterator[tuple[AsyncClient, str]]:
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
        InMemoryUserRepository(user or _user(role))
    )
    app.dependency_overrides[get_supervision_service] = lambda: SupervisionService(
        repo, FakeCache(), clock=lambda: NOW
    )
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, tokens.access_token


async def _get(
    path: str,
    *,
    role: Role = Role.ADMIN,
    repo: FakeSupervisionRepository | None = None,
    params: dict[str, str] | None = None,
) -> Response:
    async for client, token in _client(role, repo or FakeSupervisionRepository(EVENT)):
        return await client.get(
            path, params=params, headers={"Authorization": f"Bearer {token}"}
        )
    raise AssertionError("unreachable")


@pytest.mark.parametrize("path", [METRICS, EVENTS])
async def test_c1_without_a_session_is_401(path: str) -> None:
    async for client, _ in _client(Role.ADMIN, FakeSupervisionRepository()):
        response = await client.get(path)

    assert response.status_code == 401
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == INVALID_SESSION


@pytest.mark.parametrize("path", [METRICS, EVENTS])
async def test_c1_a_plain_user_gets_403_insufficient_role(path: str) -> None:
    repo = FakeSupervisionRepository(EVENT)

    response = await _get(path, role=Role.USER, repo=repo)

    assert response.status_code == 403
    assert response.json()["code"] == INSUFFICIENT_ROLE
    assert repo.metrics_asked == [] and repo.list_calls == []


@pytest.mark.parametrize("role", [Role.ADMIN, Role.MODERATOR])
@pytest.mark.parametrize("path", [METRICS, EVENTS])
async def test_c1_admins_and_moderators_get_in(path: str, role: Role) -> None:
    response = await _get(path, role=role)

    assert response.status_code == 200


async def test_c3_the_metrics_have_the_documented_fields() -> None:
    response = await _get(METRICS)

    body = response.json()
    assert set(body) == {
        "generated_at",
        "total_users",
        "active_today",
        "active_last_7_days",
        "new_users",
        "subscriptions",
        "posts",
        "outings",
        "chat_messages",
    }
    assert body["total_users"] == 12
    assert body["chat_messages"] == {"last_7_days": 20, "last_30_days": 80}
    assert body["generated_at"].startswith("2026-12-01T18:30:00")


async def test_c2_the_events_page_has_the_counts_and_no_cursor_at_the_end() -> None:
    response = await _get(EVENTS)

    body = response.json()
    assert body["next_cursor"] is None
    [item] = body["items"]
    assert set(item) == EVENT_FIELDS
    assert (item["subscriptions"], item["posts"], item["outings"]) == (4, 2, 1)
    assert item["category"] == "meteor_shower"


async def test_c2_the_filters_reach_the_service() -> None:
    repo = FakeSupervisionRepository(EVENT)

    await _get(
        EVENTS,
        repo=repo,
        params={
            "category": "lunar",
            "starts_from": "2026-12-01",
            "starts_to": "2026-12-31",
            "limit": "5",
        },
    )

    event_filter, after, limit = repo.list_calls[0]
    assert event_filter == EventFilter(
        category="lunar",
        starts_from=datetime(2026, 12, 1).date(),
        starts_to=datetime(2026, 12, 31).date(),
    )
    assert after is None
    assert limit == 6


async def test_c2_an_inverted_range_is_422_with_its_code() -> None:
    response = await _get(
        EVENTS, params={"starts_from": "2026-12-31", "starts_to": "2026-12-01"}
    )

    assert response.status_code == 422
    assert response.json()["code"] == SUPERVISION_INVALID_RANGE


async def test_c2_a_bad_cursor_is_422_with_its_code() -> None:
    response = await _get(EVENTS, params={"cursor": "not-a-cursor"})

    assert response.status_code == 422
    assert response.json()["code"] == SUPERVISION_INVALID_CURSOR


@pytest.mark.parametrize(
    "params",
    [
        pytest.param({"category": "comet"}, id="unknown-category"),
        pytest.param({"starts_from": "01/12/2026"}, id="not-iso-date"),
        pytest.param({"limit": "0"}, id="limit-too-small"),
        pytest.param({"limit": "101"}, id="limit-too-big"),
    ],
)
async def test_c2_malformed_parameters_are_validation_errors(
    params: dict[str, str],
) -> None:
    response = await _get(EVENTS, params=params)

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_c2_without_a_limit_a_page_has_twenty_events() -> None:
    repo = FakeSupervisionRepository(EVENT)

    await _get(EVENTS, repo=repo)

    assert repo.list_calls[0][2] == 21


async def test_c2_a_cursor_too_long_is_its_own_code_not_a_generic_error() -> None:
    response = await _get(EVENTS, params={"cursor": "a" * 300})

    assert response.status_code == 422
    assert response.json()["code"] == SUPERVISION_INVALID_CURSOR


@pytest.mark.parametrize(
    ("update", "code"),
    [
        pytest.param(
            {"status": AccountStatus.SUSPENDED}, ACCOUNT_SUSPENDED, id="suspended"
        ),
        pytest.param({"deleted_at": NOW}, ACCOUNT_DELETED, id="deleted"),
    ],
)
@pytest.mark.parametrize("path", [METRICS, EVENTS])
async def test_c1_an_admin_account_suspended_or_deleted_gets_403(
    path: str, update: dict[str, object], code: str
) -> None:
    repo = FakeSupervisionRepository(EVENT)
    user = _user(Role.ADMIN).model_copy(update=update)

    async for client, token in _client(Role.ADMIN, repo, user=user):
        response = await client.get(path, headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 403
    assert response.json()["code"] == code
    assert repo.metrics_asked == [] and repo.list_calls == []


@pytest.mark.parametrize("path", [METRICS, EVENTS])
async def test_with_the_database_down_it_is_503(path: str) -> None:
    response = await _get(path, repo=FakeSupervisionRepository(database_down=True))

    assert response.status_code == 503
    assert response.json()["code"] == DATABASE_UNAVAILABLE
