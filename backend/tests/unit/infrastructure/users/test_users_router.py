"""GET /api/users/me (TG-139) and GET /api/users/{id} (TG-669)."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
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
from app.application.follows.follow_service import FollowService
from app.application.shared.error_codes import USER_NOT_FOUND
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.follows.models import FollowCounts
from app.domain.users.models import AccountStatus, User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.follows.dependencies import get_follow_service
from app.infrastructure.users.dependencies import get_user_service
from app.infrastructure.users.router import router
from app.main import create_app
from tests.fakes.activity_log import FakeActivityLog
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.follows import InMemoryFollowRepository
from tests.fakes.users import InMemoryUserRepository

PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)


def _user(**overrides: object) -> User:
    user = User.create(
        google_sub="google-123",
        email="ana@example.com",
        display_name="Ana",
        avatar_url="https://example.com/ana.png",
    )
    return user.model_copy(update=overrides)


async def _client(*users: User) -> AsyncIterator[tuple[AsyncClient, str]]:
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
        InMemoryUserRepository(*users)
    )
    app.dependency_overrides[get_follow_service] = lambda: FollowService(
        InMemoryFollowRepository(users),
        InMemoryUserRepository(*users),
        FakeActivityLog(),
    )
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, tokens.access_token


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


async def test_me_returns_the_profile_of_the_authenticated_user() -> None:
    # TG-139 / US #45 criteri 7; TG-385 criteri 3 (data d'alta)
    user = _user(created_at=datetime(2026, 10, 30, 9, 15, tzinfo=UTC))
    async for client, token in _client(user):
        response = await client.get(
            "/api/users/me", headers={"Authorization": f"Bearer {token}"}
        )

    assert response.status_code == 200
    assert response.json() == {
        "id": str(user.id),
        "email": "ana@example.com",
        "display_name": "Ana",
        "avatar_url": "https://example.com/ana.png",
        "preferred_language": "ca",
        "role": "user",
        "created_at": "2026-10-30T09:15:00Z",
    }


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_me_without_a_valid_session_is_401(headers: dict[str, str]) -> None:
    # TG-139 / US #45 criteri 7
    async for client, _ in _client(_user()):
        response = await client.get("/api/users/me", headers=headers)

    _assert_problem(response, 401, INVALID_SESSION)


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"status": AccountStatus.SUSPENDED}, ACCOUNT_SUSPENDED),
        ({"status": AccountStatus.BANNED}, ACCOUNT_SUSPENDED),
        ({"deleted_at": datetime(2026, 10, 1, tzinfo=UTC)}, ACCOUNT_DELETED),
    ],
)
async def test_me_of_a_suspended_banned_or_deleted_account_is_403(
    overrides: dict[str, object], code: str
) -> None:
    # TG-139 / US #45 criteri 6
    async for client, token in _client(_user(**overrides)):
        response = await client.get(
            "/api/users/me", headers={"Authorization": f"Bearer {token}"}
        )

    _assert_problem(response, 403, code)


def test_swagger_documents_me_and_logout_with_problem_json_errors() -> None:
    paths = create_app().openapi()["paths"]

    me = paths["/api/users/me"]["get"]["responses"]
    assert set(me["200"]["content"]) == {"application/json"}
    for status in ("401", "403", "503"):
        assert set(me[status]["content"]) == {PROBLEM_JSON}
    logout = paths["/api/auth/logout"]["post"]["responses"]
    assert "204" in logout
    assert set(logout["503"]["content"]) == {PROBLEM_JSON}


def _other(**overrides: object) -> User:
    user = User.create(
        google_sub="google-456",
        email="bruna@example.com",
        display_name="Bruna",
        avatar_url="https://example.com/bruna.png",
    )
    return user.model_copy(update=overrides)


async def test_public_profile_exposes_only_the_public_fields() -> None:
    # TG-669 criteri: resposta {id, display_name, avatar_url, created_at}; TG-62
    # criteri 3: a més els comptadors i si la sessió segueix l'usuari
    other = _other(created_at=datetime(2026, 11, 2, 8, 0, tzinfo=UTC))
    async for client, token in _client(_user(), other):
        response = await client.get(
            f"/api/users/{other.id}", headers={"Authorization": f"Bearer {token}"}
        )

    assert response.status_code == 200
    assert response.json() == {
        "id": str(other.id),
        "display_name": "Bruna",
        "avatar_url": "https://example.com/bruna.png",
        "created_at": "2026-11-02T08:00:00Z",
        "followers_count": 0,
        "following_count": 0,
        "is_following": False,
    }


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_public_profile_without_a_valid_session_is_401(
    headers: dict[str, str],
) -> None:
    # TG-669 criteri: requereix sessió
    other = _other()
    async for client, _ in _client(_user(), other):
        response = await client.get(f"/api/users/{other.id}", headers=headers)

    _assert_problem(response, 401, INVALID_SESSION)


@pytest.mark.parametrize(
    "known",
    [
        pytest.param(False, id="unknown"),
        pytest.param(True, id="deleted"),
    ],
)
async def test_public_profile_of_a_missing_or_deleted_user_is_404(
    known: bool,
) -> None:
    # TG-669 criteri: inexistent o esborrat -> 404 USER_NOT_FOUND
    other = _other(deleted_at=datetime(2026, 10, 1, tzinfo=UTC))
    users = [_user(), other] if known else [_user()]
    async for client, token in _client(*users):
        response = await client.get(
            f"/api/users/{other.id}", headers={"Authorization": f"Bearer {token}"}
        )

    _assert_problem(response, 404, USER_NOT_FOUND)


async def test_public_profile_with_a_malformed_id_is_422() -> None:
    # TG-669: l'id ha de ser un UUID
    async for client, token in _client(_user()):
        response = await client.get(
            "/api/users/not-a-uuid", headers={"Authorization": f"Bearer {token}"}
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        pytest.param(
            {"status": AccountStatus.SUSPENDED}, ACCOUNT_SUSPENDED, id="suspended"
        ),
        pytest.param({"status": AccountStatus.BANNED}, ACCOUNT_SUSPENDED, id="banned"),
        pytest.param(
            {"deleted_at": datetime(2026, 10, 1, tzinfo=UTC)},
            ACCOUNT_DELETED,
            id="deleted",
        ),
    ],
)
async def test_public_profile_of_an_unusable_caller_is_403(
    overrides: dict[str, object], code: str
) -> None:
    # TG-669 review: el sol·licitant suspès/banejat/esborrat no veu cap perfil
    other = _other()
    async for client, token in _client(_user(**overrides), other):
        response = await client.get(
            f"/api/users/{other.id}", headers={"Authorization": f"Bearer {token}"}
        )

    _assert_problem(response, 403, code)


class _CountingUsers(InMemoryUserRepository):
    def __init__(self, *users: User) -> None:
        super().__init__(*users)
        self.sub_lookups = 0

    async def get_by_google_sub(self, google_sub: str) -> User | None:
        self.sub_lookups += 1
        return await super().get_by_google_sub(google_sub)


class _CountingFollows(InMemoryFollowRepository):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.reads: list[str] = []

    async def counts(self, user_id: uuid.UUID) -> FollowCounts:
        self.reads.append("counts")
        return await super().counts(user_id)

    async def is_following(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> bool:
        self.reads.append("is_following")
        return await super().is_following(follower_id, followed_id)

    async def profile_stats(
        self, user_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> tuple[FollowCounts, bool]:
        self.reads.append("profile_stats")
        return await super().profile_stats(user_id, viewer_id)


async def test_tg62_public_profile_resolves_the_session_once_and_reads_stats_once() -> (
    None
):
    # Review of PR #288: the profile did 5 queries in 3 sessions. The session account
    # is looked up once (3 queries: session account, profile, numbers) and the
    # counters plus is_following are a single read of the follows.
    viewer = _user()
    target = _user(google_sub="google-456", email="bea@example.com", display_name="Bea")
    users = _CountingUsers(viewer, target)
    follows = _CountingFollows([viewer, target])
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
    app.dependency_overrides[get_user_service] = lambda: UserService(users)
    app.dependency_overrides[get_follow_service] = lambda: FollowService(
        follows, users, FakeActivityLog()
    )
    tokens = await auth.login("google-id-token")
    users.sub_lookups = 0
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        response = await http.get(
            f"/api/users/{target.id}",
            headers={"Authorization": f"Bearer {tokens.access_token}"},
        )

    assert response.status_code == 200
    assert users.sub_lookups == 1
    assert follows.reads == ["profile_stats"]
