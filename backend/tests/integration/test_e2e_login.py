"""TG-361: real database and Redis session behavior for test-only login."""

import hashlib
import os
import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.test_login_service import TestLoginService
from app.infrastructure.auth.google_verifier import GoogleJwksVerifier
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.e2e.role_store import SqlTestRoleStore
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.dependencies import build_user_service
from app.main import create_app

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)


@pytest.fixture
async def client(
    monkeypatch: pytest.MonkeyPatch, e2e_engine: AsyncEngine, redis: Redis
) -> AsyncIterator[AsyncClient]:
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    app = create_app()
    factory = async_sessionmaker(e2e_engine, expire_on_commit=False)
    users = build_user_service(factory)
    app.state.session_factory = factory
    app.state.user_service = users
    async with httpx.AsyncClient() as google:
        app.state.auth_service = AuthService(
            GoogleJwksVerifier(google, ["test-client"]),
            JwtTokenCodec("i" * 40),
            RedisSessionStore(redis, RedisPubSub(redis)),
            UserAccountGateway(users),
            SessionDurations(access_seconds=900, refresh_seconds=2592000),
        )
        app.state.test_login_service = TestLoginService(
            app.state.auth_service, SqlTestRoleStore(factory)
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield http


@pytest.mark.parametrize("role", ["user", "moderator", "admin"])
async def test_tg361_login_issues_real_session_and_reuses_user(
    client: AsyncClient, role: str
) -> None:
    login = await client.post("/api/auth/test-login", json={"role": role})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    profile = await client.get("/api/users/me", headers=headers)
    assert profile.status_code == 200
    assert profile.json()["role"] == role
    again = await client.post("/api/auth/test-login", json={"role": role})
    headers = {"Authorization": f"Bearer {again.json()['access_token']}"}
    assert (await client.get("/api/users/me", headers=headers)).json()[
        "id"
    ] == profile.json()["id"]


async def test_tg361_rejects_non_test_identity(client: AsyncClient) -> None:
    response = await client.post(
        "/api/auth/test-login", json={"role": "admin", "email": "real@example.com"}
    )
    assert response.status_code == 422


async def test_tg361_does_not_log_into_a_colliding_real_account(
    client: AsyncClient, e2e_engine: AsyncEngine, redis: Redis
) -> None:
    email = "admin@example.test"
    subject = "e2e:" + hashlib.sha256(email.encode()).hexdigest()
    account_id = uuid.uuid7()
    async with e2e_engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO users (id, email) VALUES (:id, :email)"),
            {"id": account_id, "email": "real@example.com"},
        )
        await conn.execute(
            text(
                "INSERT INTO user_identities (provider, subject, user_id) "
                "VALUES ('google', :subject, :id)"
            ),
            {"subject": subject, "id": account_id},
        )

    response = await client.post(
        "/api/auth/test-login", json={"role": "admin", "email": email}
    )

    assert response.status_code == 409
    assert await redis.keys("session:*") == []
