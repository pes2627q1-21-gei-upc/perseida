"""Users and logout API with PostgreSQL and Redis for real (TG-140, US #45).

Only Google is simulated (respx + a throwaway RSA key); the app is wired as the
lifespan does it, with the real session store and user repository.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from alembic import command
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.application.devices.device_service import DeviceService
from app.application.shared.error_codes import USER_NOT_FOUND
from app.application.users.errors import EMAIL_ALREADY_REGISTERED
from app.domain.auth.models import SessionClaims, TokenType
from app.infrastructure.auth.google_verifier import (
    GOOGLE_CERTS_URL,
    GoogleJwksVerifier,
)
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.devices.repository import SqlDeviceRegistry
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.dependencies import build_user_service
from app.main import create_app
from tests.factories.google import CLIENT_ID, KEY, jwk, token

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

PROBLEM_JSON = "application/problem+json"


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture
def google_certs() -> Iterator[respx.Route]:
    with respx.mock(assert_all_called=False) as mock:
        yield mock.get(GOOGLE_CERTS_URL).respond(json={"keys": [jwk(KEY, "k1")]})


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        async with engine.begin() as connection:
            await connection.execute(text("DELETE FROM daily_streaks"))
            await connection.execute(text("DELETE FROM user_achievements"))
            await connection.execute(text("DELETE FROM user_identities"))
            await connection.execute(text("DELETE FROM users"))
        await engine.dispose()


@pytest.fixture
async def redis() -> AsyncIterator[Redis]:
    client = Redis.from_url(RedisSettings().redis_url, decode_responses=True)
    try:
        yield client
    finally:
        await client.aclose()


@pytest.fixture
async def client(
    google_certs: respx.Route, engine: AsyncEngine, redis: Redis
) -> AsyncIterator[AsyncClient]:
    users = build_user_service(async_sessionmaker(engine, expire_on_commit=False))
    async with httpx.AsyncClient() as google:
        app: FastAPI = create_app()
        app.state.user_service = users
        # The public profile reads the follow counters (TG-62).
        app.state.session_factory = async_sessionmaker(engine, expire_on_commit=False)
        # The logout may unregister a push device (TG-73).
        app.state.device_service = DeviceService(
            SqlDeviceRegistry(async_sessionmaker(engine, expire_on_commit=False))
        )
        app.state.auth_service = AuthService(
            GoogleJwksVerifier(google, [CLIENT_ID]),
            JwtTokenCodec("i" * 40),
            RedisSessionStore(redis, RedisPubSub(redis)),
            UserAccountGateway(users),
            SessionDurations(access_seconds=900, refresh_seconds=2_592_000),
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield http


@pytest.fixture
def sub() -> str:
    return f"it-{uuid.uuid4().hex}"


async def login(
    client: AsyncClient, sub: str, email: str | None = None, **body: Any
) -> Response:
    id_token = token(sub=sub, email=email or f"{sub}@example.test", name="Ana")
    return await client.post("/api/auth/google", json={"id_token": id_token, **body})


def bearer(tokens: dict[str, Any], kind: str = "access_token") -> dict[str, str]:
    return {"Authorization": f"Bearer {tokens[kind]}"}


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


async def scalar(engine: AsyncEngine, sql: str, **params: Any) -> Any:
    async with engine.connect() as connection:
        return (await connection.execute(text(sql), params)).scalar_one()


async def test_first_login_creates_the_account_and_returns_the_session(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-140 / US #45 criteri 2
    response = await login(client, sub, language="es")

    assert response.status_code == 200
    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text(
                    "SELECT u.email, u.display_name, u.role, u.preferred_language "
                    "FROM users u JOIN user_identities i ON i.user_id = u.id "
                    "WHERE i.provider = 'google' AND i.subject = :sub"
                ),
                {"sub": sub},
            )
        ).one()
    assert tuple(row) == (f"{sub}@example.test", "Ana", "user", "es")


async def test_a_returning_login_updates_last_login_without_duplicates(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-140 / US #45 criteri 3
    await login(client, sub)
    before = await scalar(
        engine,
        "SELECT last_login_at FROM users WHERE email = :e",
        e=f"{sub}@example.test",
    )

    response = await login(client, sub)

    after = await scalar(
        engine,
        "SELECT last_login_at FROM users WHERE email = :e",
        e=f"{sub}@example.test",
    )
    assert response.status_code == 200
    assert after > before
    assert await scalar(engine, "SELECT count(*) FROM users") == 1
    assert await scalar(engine, "SELECT count(*) FROM user_identities") == 1


async def test_two_simultaneous_first_logins_leave_a_single_account(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-140 / US #45 criteri 4
    responses = await asyncio.gather(*(login(client, sub) for _ in range(4)))

    assert [r.status_code for r in responses] == [200] * 4
    assert await scalar(engine, "SELECT count(*) FROM users") == 1
    assert await scalar(engine, "SELECT count(*) FROM user_identities") == 1


async def test_an_email_of_another_google_account_is_a_409(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-140 / US #45 criteri 3: cap duplicat per email
    await login(client, sub, email="shared@example.test")

    response = await login(client, f"{sub}-other", email="shared@example.test")

    assert_problem(response, 409, EMAIL_ALREADY_REGISTERED)
    assert await scalar(engine, "SELECT count(*) FROM users") == 1


async def test_a_deleted_account_is_a_403_and_no_new_user_is_created(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-140 / US #45 criteri 5
    await login(client, sub)
    async with engine.begin() as connection:
        await connection.execute(text("UPDATE users SET deleted_at = now()"))

    response = await login(client, sub)

    assert_problem(response, 403, ACCOUNT_DELETED)
    assert await scalar(engine, "SELECT count(*) FROM users") == 1
    assert await scalar(engine, "SELECT count(*) FROM user_identities") == 1


@pytest.mark.parametrize("status", ["suspended", "banned"])
async def test_a_suspended_or_banned_account_is_a_403_on_login_and_on_me(
    client: AsyncClient, engine: AsyncEngine, sub: str, status: str
) -> None:
    # TG-140 / US #45 criteri 6
    tokens = (await login(client, sub)).json()
    async with engine.begin() as connection:
        await connection.execute(text("UPDATE users SET status = :s"), {"s": status})

    relogin = await login(client, sub)
    me = await client.get("/api/users/me", headers=bearer(tokens))

    assert_problem(relogin, 403, ACCOUNT_SUSPENDED)
    assert_problem(me, 403, ACCOUNT_SUSPENDED)


async def test_me_returns_the_profile_with_a_valid_session(
    client: AsyncClient, sub: str
) -> None:
    # TG-140 / US #45 criteri 7; TG-385 criteri 3 (data d'alta)
    tokens = (await login(client, sub, language="en")).json()

    response = await client.get("/api/users/me", headers=bearer(tokens))

    body = response.json()
    assert response.status_code == 200
    assert uuid.UUID(body.pop("id")).version == 7
    assert datetime.fromisoformat(body.pop("created_at")).tzinfo is not None
    assert body == {
        "email": f"{sub}@example.test",
        "display_name": "Ana",
        "avatar_url": "https://example.com/ana.png",
        "preferred_language": "en",
        "role": "user",
    }


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_me_without_a_valid_session_is_a_401(
    client: AsyncClient, headers: dict[str, str]
) -> None:
    # TG-140 / US #45 criteri 7
    assert_problem(
        await client.get("/api/users/me", headers=headers), 401, INVALID_SESSION
    )


async def test_logout_revokes_the_access_and_the_refresh_token(
    client: AsyncClient, sub: str
) -> None:
    # TG-140 / US #45 criteri 8
    tokens = (await login(client, sub)).json()

    logout = await client.post("/api/auth/logout", headers=bearer(tokens))
    me = await client.get("/api/users/me", headers=bearer(tokens))
    refresh = await client.post(
        "/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )

    assert logout.status_code == 204
    assert_problem(me, 401, INVALID_SESSION)
    assert_problem(refresh, 401, INVALID_SESSION)


async def test_logout_keeps_the_other_sessions_of_the_user(
    client: AsyncClient, sub: str
) -> None:
    closed = (await login(client, sub)).json()
    kept = (await login(client, sub)).json()

    await client.post("/api/auth/logout", headers=bearer(closed))

    assert (await client.get("/api/users/me", headers=bearer(kept))).status_code == 200


async def test_logout_is_idempotent(client: AsyncClient, sub: str) -> None:
    # TG-140 / US #45 criteri 10
    tokens = (await login(client, sub)).json()

    first = await client.post("/api/auth/logout", headers=bearer(tokens))
    second = await client.post("/api/auth/logout", headers=bearer(tokens))
    without_token = await client.post("/api/auth/logout")
    forged = await client.post(
        "/api/auth/logout", headers={"Authorization": "Bearer forged"}
    )

    assert [r.status_code for r in (first, second, without_token, forged)] == [204] * 4


async def test_logout_with_an_expired_access_token_still_revokes_the_refresh(
    client: AsyncClient, sub: str
) -> None:
    # TG-138 / US #45 criteri 10: l'access dura 15 min, el refresh 30 dies
    tokens = (await login(client, sub)).json()
    codec = JwtTokenCodec("i" * 40)
    live = codec.decode(tokens["refresh_token"])
    expired = codec.encode(
        SessionClaims(
            sub=live.sub,
            jti=uuid.uuid4().hex,
            sid=live.sid,
            type=TokenType.ACCESS,
            exp=datetime.now(UTC) - timedelta(hours=1),
        )
    )

    logout = await client.post(
        "/api/auth/logout", headers={"Authorization": f"Bearer {expired}"}
    )
    refresh = await client.post(
        "/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )

    assert logout.status_code == 204
    assert_problem(refresh, 401, INVALID_SESSION)


SQL_INJECTION_PAYLOADS = [
    "'; DROP TABLE users; --",
    "' OR '1'='1",
    "x'); DELETE FROM user_identities; --",
    'a" OR 1=1 --',
    "1; SELECT pg_sleep(5); --",
]


@pytest.mark.parametrize("payload", SQL_INJECTION_PAYLOADS)
async def test_sql_injection_payloads_in_the_google_profile_are_stored_as_plain_text(
    client: AsyncClient, engine: AsyncEngine, sub: str, payload: str
) -> None:
    # Hardening: every value is a bound parameter, so a payload is just a string
    # An email cannot hold blanks (rejected as USER_EMAIL_INVALID), the rest is kept.
    email = f"{''.join(payload.split())}{sub}@example.test"
    id_token = token(sub=f"{payload}{sub}", email=email, name=payload)

    login_response = await client.post("/api/auth/google", json={"id_token": id_token})
    me = await client.get("/api/users/me", headers=bearer(login_response.json()))

    assert login_response.status_code == 200
    assert me.json()["display_name"] == payload.strip()
    assert me.json()["email"] == email.lower()
    # The tables are intact and the injected statements did nothing
    assert await scalar(engine, "SELECT count(*) FROM users") == 1
    assert await scalar(engine, "SELECT count(*) FROM user_identities") == 1


async def test_a_payload_in_the_language_field_is_ignored(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    response = await login(client, sub, language="ca';DROP TABLE--")

    assert response.status_code == 200
    assert await scalar(engine, "SELECT preferred_language FROM users") == "ca"


async def test_markup_in_the_profile_comes_back_as_inert_json(
    client: AsyncClient, sub: str
) -> None:
    # Hardening: the API never answers HTML, and nosniff stops a browser from guessing
    markup = "<script>alert(document.cookie)</script><img src=x onerror=alert(1)>"
    id_token = token(sub=sub, email=f"{sub}@example.test", name=markup)
    tokens = (await client.post("/api/auth/google", json={"id_token": id_token})).json()

    response = await client.get("/api/users/me", headers=bearer(tokens))

    assert response.headers["content-type"] == "application/json"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["content-security-policy"].startswith("default-src 'none'")
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["display_name"] == markup


async def test_a_dangerous_avatar_link_is_not_stored(
    client: AsyncClient, sub: str
) -> None:
    id_token = token(
        sub=sub,
        email=f"{sub}@example.test",
        picture="javascript:alert(document.cookie)",
    )
    tokens = (await client.post("/api/auth/google", json={"id_token": id_token})).json()

    response = await client.get("/api/users/me", headers=bearer(tokens))

    assert response.json()["avatar_url"] is None


async def test_control_characters_in_the_name_do_not_break_the_login(
    client: AsyncClient, sub: str
) -> None:
    # A NUL byte makes PostgreSQL refuse the text: it must be stripped, not a 500
    id_token = token(sub=sub, email=f"{sub}@example.test", name="Ana\x00 Lovelace")

    response = await client.post("/api/auth/google", json={"id_token": id_token})
    me = await client.get("/api/users/me", headers=bearer(response.json()))

    assert response.status_code == 200
    assert me.json()["display_name"] == "Ana Lovelace"


async def test_patch_me_changes_the_language_and_persists_it(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-92 / US #92 criteri 1
    tokens = (await login(client, sub, language="ca")).json()

    response = await client.patch(
        "/api/users/me", json={"preferred_language": "es"}, headers=bearer(tokens)
    )
    me = await client.get("/api/users/me", headers=bearer(tokens))

    assert response.status_code == 200
    assert response.json()["preferred_language"] == "es"
    assert response.json()["email"] == f"{sub}@example.test"
    assert me.json()["preferred_language"] == "es"
    assert (
        await scalar(
            engine,
            "SELECT preferred_language FROM users WHERE email = :e",
            e=f"{sub}@example.test",
        )
        == "es"
    )


@pytest.mark.parametrize(
    "body",
    [
        pytest.param({"preferred_language": "fr"}, id="unsupported-value"),
        pytest.param({"preferred_language": None}, id="null"),
        pytest.param({}, id="absent"),
    ],
)
async def test_patch_me_with_an_invalid_language_is_a_422_and_changes_nothing(
    client: AsyncClient, engine: AsyncEngine, sub: str, body: dict[str, Any]
) -> None:
    # TG-92 / US #92 criteri 1
    tokens = (await login(client, sub, language="en")).json()

    response = await client.patch("/api/users/me", json=body, headers=bearer(tokens))

    assert_problem(response, 422, "VALIDATION_ERROR")
    assert (
        await scalar(
            engine,
            "SELECT preferred_language FROM users WHERE email = :e",
            e=f"{sub}@example.test",
        )
        == "en"
    )


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_patch_me_without_a_valid_session_is_a_401(
    client: AsyncClient, headers: dict[str, str]
) -> None:
    # TG-92 / US #92 criteri 1
    response = await client.patch(
        "/api/users/me", json={"preferred_language": "es"}, headers=headers
    )

    assert_problem(response, 401, INVALID_SESSION)


@pytest.mark.parametrize(
    ("update", "code"),
    [
        pytest.param("status = 'suspended'", ACCOUNT_SUSPENDED, id="suspended"),
        pytest.param("deleted_at = now()", ACCOUNT_DELETED, id="deleted"),
    ],
)
async def test_patch_me_on_an_unusable_account_is_a_403_and_changes_nothing(
    client: AsyncClient, engine: AsyncEngine, sub: str, update: str, code: str
) -> None:
    # TG-92 / US #92 criteri 1
    tokens = (await login(client, sub, language="ca")).json()
    email = f"{sub}@example.test"
    async with engine.begin() as connection:
        await connection.execute(
            text(f"UPDATE users SET {update} WHERE email = :e"), {"e": email}
        )

    response = await client.patch(
        "/api/users/me", json={"preferred_language": "es"}, headers=bearer(tokens)
    )

    assert_problem(response, 403, code)
    assert (
        await scalar(
            engine,
            "SELECT preferred_language FROM users WHERE email = :e",
            e=email,
        )
        == "ca"
    )


async def test_patch_me_only_changes_the_account_of_the_session(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-92 / US #92 criteri 2: l'usuari surt de la sessió, no del cos
    mine = (await login(client, sub, language="ca")).json()
    other_sub = f"{sub}-other"
    other = (await login(client, other_sub, language="ca")).json()
    other_id = (await client.get("/api/users/me", headers=bearer(other))).json()["id"]

    response = await client.patch(
        "/api/users/me",
        json={
            "preferred_language": "en",
            "id": other_id,
            "email": f"{other_sub}@example.test",
        },
        headers=bearer(mine),
    )

    assert response.status_code == 200
    assert response.json()["preferred_language"] == "en"
    assert response.json()["id"] != other_id
    assert (
        await scalar(
            engine,
            "SELECT preferred_language FROM users WHERE email = :e",
            e=f"{other_sub}@example.test",
        )
        == "ca"
    )
    assert (await client.get("/api/users/me", headers=bearer(other))).json()[
        "preferred_language"
    ] == "ca"


async def test_patch_me_ignores_extra_fields_such_as_email_and_role(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-92 / US #92 criteri 2: el cos no pot canviar l'email ni el rol
    tokens = (await login(client, sub, language="ca")).json()

    response = await client.patch(
        "/api/users/me",
        json={
            "preferred_language": "es",
            "email": "hacker@example.test",
            "role": "admin",
        },
        headers=bearer(tokens),
    )

    assert response.status_code == 200
    assert response.json()["preferred_language"] == "es"
    assert response.json()["email"] == f"{sub}@example.test"
    assert response.json()["role"] == "user"
    assert await scalar(engine, "SELECT role FROM users") == "user"
    assert await scalar(engine, "SELECT email FROM users") == f"{sub}@example.test"


async def _user_id(client: AsyncClient, sub: str) -> str:
    tokens = (await login(client, sub)).json()
    return str((await client.get("/api/users/me", headers=bearer(tokens))).json()["id"])


async def test_public_profile_returns_only_public_fields_of_another_user(
    client: AsyncClient, sub: str
) -> None:
    # TG-669 criteri: perfil públic sense dades privades
    me = (await login(client, sub)).json()
    other_id = await _user_id(client, f"{sub}-other")

    response = await client.get(f"/api/users/{other_id}", headers=bearer(me))

    body = response.json()
    assert response.status_code == 200
    assert datetime.fromisoformat(body.pop("created_at")).tzinfo is not None
    assert body == {
        "id": other_id,
        "display_name": "Ana",
        "avatar_url": "https://example.com/ana.png",
        "followers_count": 0,
        "following_count": 0,
        "is_following": False,
    }


async def test_public_profile_requires_a_session(client: AsyncClient) -> None:
    # TG-669 criteri: 401 sense sessió
    response = await client.get(f"/api/users/{uuid.uuid7()}")

    assert_problem(response, 401, INVALID_SESSION)


async def test_public_profile_of_an_unknown_or_deleted_user_is_404(
    client: AsyncClient, engine: AsyncEngine, sub: str
) -> None:
    # TG-669 criteri: inexistent o esborrat -> 404 USER_NOT_FOUND
    me = (await login(client, sub)).json()
    gone_id = await _user_id(client, f"{sub}-gone")
    async with engine.begin() as connection:
        await connection.execute(
            text("UPDATE users SET deleted_at = now() WHERE id = :id"),
            {"id": uuid.UUID(gone_id)},
        )

    deleted = await client.get(f"/api/users/{gone_id}", headers=bearer(me))
    unknown = await client.get(f"/api/users/{uuid.uuid7()}", headers=bearer(me))

    assert_problem(deleted, 404, USER_NOT_FOUND)
    assert_problem(unknown, 404, USER_NOT_FOUND)


@pytest.mark.parametrize(
    ("column", "value", "code"),
    [
        ("status", "'suspended'", ACCOUNT_SUSPENDED),
        ("status", "'banned'", ACCOUNT_SUSPENDED),
        ("deleted_at", "now()", ACCOUNT_DELETED),
    ],
)
async def test_public_profile_of_an_unusable_caller_is_a_403(
    client: AsyncClient,
    engine: AsyncEngine,
    sub: str,
    column: str,
    value: str,
    code: str,
) -> None:
    # TG-669 review: l'estat de qui fa la crida es comprova com a /users/me
    me = (await login(client, sub)).json()
    other_id = await _user_id(client, f"{sub}-other")
    async with engine.begin() as connection:
        await connection.execute(
            text(f"UPDATE users SET {column} = {value} WHERE id <> :id"),  # noqa: S608
            {"id": uuid.UUID(other_id)},
        )

    response = await client.get(f"/api/users/{other_id}", headers=bearer(me))

    assert_problem(response, 403, code)
