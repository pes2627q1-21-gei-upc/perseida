"""Follows router (TG-62, tasks #745 and #746) over the in-memory fakes.

What the API test with PostgreSQL cannot reach cheaply: a database that is down
(503), the default page size and what the OpenAPI document promises.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.follows.follow_service import FollowService
from app.application.shared.errors import ExternalServiceError
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.follows.models import Follow
from app.domain.users.models import User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.follows.dependencies import (
    get_follow_service,
    get_follower_notifier,
)
from app.infrastructure.follows.router import router
from app.infrastructure.users.dependencies import get_user_service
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
NOW = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)
DOWN = "DATABASE_UNAVAILABLE"


class DownFollowRepository(InMemoryFollowRepository):
    """Every call fails like an unreachable database (ExternalServiceError)."""

    async def follow(self, follow: Follow) -> Any:
        raise ExternalServiceError(DOWN)

    async def unfollow(self, follower_id: uuid.UUID, followed_id: uuid.UUID) -> Any:
        raise ExternalServiceError(DOWN)

    async def counts(self, user_id: uuid.UUID) -> Any:
        raise ExternalServiceError(DOWN)

    async def following_ids(self, user_id: uuid.UUID, limit: int | None = None) -> Any:
        raise ExternalServiceError(DOWN)

    async def profile_stats(self, user_id: uuid.UUID, viewer_id: uuid.UUID) -> Any:
        raise ExternalServiceError(DOWN)

    async def list_followers(self, *args: Any, **kwargs: Any) -> Any:
        raise ExternalServiceError(DOWN)

    async def list_following(self, *args: Any, **kwargs: Any) -> Any:
        raise ExternalServiceError(DOWN)


def _user(name: str, sub: str | None = None) -> User:
    return User.create(
        google_sub=sub or f"sub-{name}",
        email=f"{name}@example.com",
        display_name=name.title(),
    )


class SpyFollowerNotifier:
    def __init__(self) -> None:
        self.calls: list[tuple[uuid.UUID, uuid.UUID]] = []

    async def new_follower(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> None:
        self.calls.append((follower_id, followed_id))


async def _client(
    repo: InMemoryFollowRepository,
    *users: User,
    notifier: SpyFollowerNotifier | None = None,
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
    user_repo = InMemoryUserRepository(*users)
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(user_repo)
    app.dependency_overrides[get_follow_service] = lambda: FollowService(
        repo, user_repo, FakeActivityLog()
    )
    app.dependency_overrides[get_follower_notifier] = lambda: notifier
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


ME = _user("ana", sub="google-123")
OTHER = _user("bruna")


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", f"/api/users/{OTHER.id}/follow"),
        ("DELETE", f"/api/users/{OTHER.id}/follow"),
        ("GET", f"/api/users/{OTHER.id}/followers"),
        ("GET", f"/api/users/{OTHER.id}/following"),
        ("GET", "/api/users/me/following/ids"),
    ],
    ids=["follow", "unfollow", "followers", "following", "ids"],
)
async def test_tg62_c3_a_database_that_is_down_is_503_problem_json(
    method: str, path: str
) -> None:
    repo = DownFollowRepository([ME, OTHER])
    async for client, headers in _client(repo, ME, OTHER):
        response = await client.request(method, path, headers=headers)

    _assert_problem(response, 503, DOWN)


async def test_tg62_c3_the_default_page_has_20_items_and_a_next_cursor() -> None:
    fans = [_user(f"fan{i}") for i in range(21)]
    follows = tuple(
        Follow(
            id=uuid.uuid7(),
            follower_id=fan.id,
            followed_id=OTHER.id,
            created_at=NOW + timedelta(minutes=i),
        )
        for i, fan in enumerate(fans)
    )
    repo = InMemoryFollowRepository([ME, OTHER, *fans], follows=follows)
    async for client, headers in _client(repo, ME, OTHER, *fans):
        response = await client.get(f"/api/users/{OTHER.id}/followers", headers=headers)

    body = response.json()
    assert len(body["items"]) == 20
    assert body["next_cursor"] is not None


def test_tg62_c3_the_openapi_documents_the_follow_endpoints() -> None:
    schema = create_app().openapi()
    paths = schema["paths"]

    follow = paths["/api/users/{user_id}/follow"]
    assert set(follow) == {"post", "delete"}
    for method in follow.values():
        assert "204" in method["responses"]
        for code in ("401", "403", "422", "503"):
            assert set(method["responses"][code]["content"]) == {PROBLEM_JSON}
    assert set(follow["post"]["responses"]["404"]["content"]) == {PROBLEM_JSON}
    for name in ("followers", "following"):
        responses = paths[f"/api/users/{{user_id}}/{name}"]["get"]["responses"]
        assert set(responses["200"]["content"]) == {"application/json"}
        for code in ("401", "403", "404", "422", "503"):
            assert set(responses[code]["content"]) == {PROBLEM_JSON}
    ids = paths["/api/users/me/following/ids"]["get"]["responses"]
    assert set(ids["200"]["content"]) == {"application/json"}
    for code in ("401", "403", "503"):
        assert set(ids[code]["content"]) == {PROBLEM_JSON}


def test_tg62_c3_the_public_profile_schema_has_the_follow_fields() -> None:
    schema = create_app().openapi()["components"]["schemas"]["PublicUserResponse"]

    assert {"followers_count", "following_count", "is_following"} <= set(
        schema["properties"]
    )
    assert {"followers_count", "following_count", "is_following"} <= set(
        schema["required"]
    )


@pytest.mark.parametrize("method", ["post", "delete"])
def test_tg62_c3_follow_and_unfollow_declare_the_429_of_the_proxy_limit(
    method: str,
) -> None:
    # Review of PR #288: following and unfollowing are limited like the events and
    # the asteroids, by the proxy (nginx), which answers with the RATE_LIMITED
    # problem+json and `Retry-After`. The API only documents it.
    operation = create_app().openapi()["paths"]["/api/users/{user_id}/follow"][method]

    response = operation["responses"]["429"]

    assert set(response["content"]) == {PROBLEM_JSON}
    assert "RATE_LIMITED" in response["description"]
    assert "Retry-After" in response["description"]


def test_tg62_c3_the_reads_of_the_follows_do_not_declare_the_follow_limit() -> None:
    paths = create_app().openapi()["paths"]

    for path in ("/api/users/{user_id}/followers", "/api/users/{user_id}/following"):
        assert "429" not in paths[path]["get"]["responses"]
    assert "429" not in paths["/api/users/me/following/ids"]["get"]["responses"]


# --- the notice to the followed (TG-876) --------------------------------------------


async def test_tg876_a_new_follow_notifies_the_followed_once() -> None:
    me, grace = _user("ana", IDENTITY.google_sub), _user("grace")
    repo = InMemoryFollowRepository((me, grace))
    notifier = SpyFollowerNotifier()

    async for http, headers in _client(repo, me, grace, notifier=notifier):
        for _ in range(2):
            response = await http.post(f"/api/users/{grace.id}/follow", headers=headers)
            assert response.status_code == 204

    assert notifier.calls == [(me.id, grace.id)]
