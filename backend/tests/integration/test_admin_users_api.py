"""Admin user management API with PostgreSQL and Redis for real (TG-78, tasca TG-689).

Routes (prefix ``/api``, tag ``admin``, all behind ``require_role(Role.ADMIN)``):
``GET /api/admin/users``, ``PUT`` and ``DELETE /api/admin/users/{user_id}/suspension``.

Only Google is simulated (respx + a throwaway RSA key). Every test uses accounts of
its own (a unique tag in the e-mail) inside a transaction that is rolled back, and
Redis is emptied by the ``redis`` fixture.

Expected red (before the feat): ``ImportError`` on
``app.infrastructure.users.dependencies.build_user_admin_service``; that name
is the contract fixed for the production code, as is
``app.state.user_admin_service`` and the router registered by ``create_app`` with
prefix ``/api``.
"""

import asyncio
import json
import os
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Annotated, Any

import httpx
import pytest
import respx
from alembic.config import Config
from fastapi import APIRouter, Depends, FastAPI
from httpx import ASGITransport, AsyncClient, Response
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import ACCOUNT_SUSPENDED, INVALID_SESSION
from app.application.shared.error_codes import INSUFFICIENT_ROLE, USER_NOT_FOUND
from app.application.shared.errors import ExternalServiceError
from app.application.users.admin_user_service import UserAdminService
from app.domain.realtime.models import revocation_channel
from app.domain.users.models import Role, User
from app.infrastructure.auth.google_verifier import (
    GOOGLE_CERTS_URL,
    GoogleJwksVerifier,
)
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.dependencies import (
    build_user_admin_service,
    build_user_service,
    require_role,
)
from app.infrastructure.users.repository import (
    SqlUserAdminRepository,
    SqlUserRepository,
)
from app.main import create_app
from tests.factories.google import CLIENT_ID, KEY, jwk, token
from tests.integration.isolation import row_counts
from tests.integration.problem_check import PROBLEM_MEDIA_TYPE

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

ADMIN_USERS = "/api/admin/users"
ITEM_KEYS = {
    "id",
    "email",
    "display_name",
    "avatar_url",
    "role",
    "status",
    "created_at",
    "last_login_at",
    "suspension",
}

# A route open to staff that exists only in this test (the real ones are admin-only).
probe = APIRouter()


@probe.get("/api/_probe/staff")
async def staff_probe(
    user: Annotated[User, Depends(require_role(Role.ADMIN, Role.MODERATOR))],
) -> dict[str, str]:
    return {"role": user.role}


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_schema_at_head: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
def google_certs() -> Iterator[respx.Route]:
    with respx.mock(assert_all_called=False) as mock:
        yield mock.get(GOOGLE_CERTS_URL).respond(json={"keys": [jwk(KEY, "k1")]})


@pytest.fixture
async def connection() -> AsyncIterator[AsyncConnection]:
    """One connection inside a transaction that is rolled back after the test."""
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
def factory(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=connection,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
async def client(
    google_certs: respx.Route,
    factory: async_sessionmaker[AsyncSession],
    redis: Redis,
) -> AsyncIterator[AsyncClient]:
    users = build_user_service(factory)
    async with httpx.AsyncClient() as google:
        app: FastAPI = create_app()
        app.include_router(probe)
        app.state.user_service = users
        app.state.user_admin_service = build_user_admin_service(factory, redis)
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
def tag() -> str:
    """A string no other account has: lets a listing be narrowed to this test."""
    return f"adm{uuid.uuid4().hex[:12]}"


class Account:
    """An account created through the real login."""

    def __init__(self, sub: str, email: str, tokens: dict[str, Any]) -> None:
        self.sub = sub
        self.email = email
        self.tokens = tokens

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.tokens['access_token']}"}


async def google_login(client: AsyncClient, sub: str, email: str) -> Response:
    return await client.post(
        "/api/auth/google",
        json={"id_token": token(sub=sub, email=email, name=f"Name {email[:6]}")},
    )


async def make_account(client: AsyncClient, tag: str, label: str = "u") -> Account:
    sub = f"{tag}-{label}-{uuid.uuid4().hex[:6]}"
    email = f"{sub}@example.test"
    response = await google_login(client, sub, email)
    assert response.status_code == 200
    return Account(sub, email, response.json())


async def set_column(
    connection: AsyncConnection, email: str, column: str, value: str | None
) -> None:
    # ``column`` is one of the literals below, never user input (ADR-0024).
    assert column in {"role", "status", "deleted_at"}
    expression = "now()" if column == "deleted_at" and value else ":value"
    params: dict[str, Any] = {"email": email}
    if expression == ":value":
        params["value"] = value
    await connection.execute(
        text(f"UPDATE users SET {column} = {expression} WHERE email = :email"),  # noqa: S608
        params,
    )


async def make_admin(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> Account:
    admin = await make_account(client, tag, "admin")
    await set_column(connection, admin.email, "role", "admin")
    return admin


async def name_admin(connection: AsyncConnection, admin: Account, tag: str) -> str:
    """Give the admin a name no other account in the test has."""
    name = f"Admin {tag}"
    await connection.execute(
        text("UPDATE users SET display_name = :name WHERE email = :email"),
        {"name": name, "email": admin.email},
    )
    return name


async def user_id_of(connection: AsyncConnection, email: str) -> str:
    row = await connection.execute(
        text("SELECT id FROM users WHERE email = :email"), {"email": email}
    )
    return str(row.scalar_one())


def assert_problem(response: Response, status: int, code: str) -> dict[str, Any]:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_MEDIA_TYPE)
    body: dict[str, Any] = response.json()
    assert body["code"] == code
    assert body["status"] == status
    return body


def error_fields(body: dict[str, Any]) -> list[str]:
    return [error["field"] for error in body["errors"]]


async def suspend(
    client: AsyncClient,
    admin: Account,
    target_id: str,
    reason: str = "Spam repetit",
) -> Response:
    return await client.put(
        f"{ADMIN_USERS}/{target_id}/suspension",
        headers=admin.headers,
        json={"reason": reason},
    )


# --------------------------------------------------------------------- access

# Fix: els ids dels parametrize han de ser iguals a tots els workers de xdist
ROUTE_USER_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", ADMIN_USERS),
        ("PUT", f"{ADMIN_USERS}/{ROUTE_USER_ID}/suspension"),
        ("DELETE", f"{ADMIN_USERS}/{ROUTE_USER_ID}/suspension"),
    ],
)
async def test_without_a_session_every_route_is_a_401(
    client: AsyncClient, method: str, path: str
) -> None:
    # TG-78 criteri 1 i 2: només els admins; sense sessió, 401
    response = await client.request(method, path, json={"reason": "x"})

    assert_problem(response, 401, INVALID_SESSION)


@pytest.mark.parametrize("role", ["user", "moderator"])
@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", ADMIN_USERS),
        ("PUT", f"{ADMIN_USERS}/{ROUTE_USER_ID}/suspension"),
        ("DELETE", f"{ADMIN_USERS}/{ROUTE_USER_ID}/suspension"),
    ],
)
async def test_a_user_or_a_moderator_is_a_403_on_every_route(
    client: AsyncClient,
    connection: AsyncConnection,
    tag: str,
    method: str,
    path: str,
    role: str,
) -> None:
    # TG-78 criteri 1 i 2: user i moderator no hi entren
    account = await make_account(client, tag)
    await set_column(connection, account.email, "role", role)

    response = await client.request(
        method, path, headers=account.headers, json={"reason": "x"}
    )

    assert_problem(response, 403, INSUFFICIENT_ROLE)


# ----------------------------------------------------------------------- list


async def test_the_list_gives_the_items_without_the_google_sub(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: llistat amb la forma acordada i mai el google_sub
    admin = await make_admin(client, connection, tag)

    response = await client.get(ADMIN_USERS, headers=admin.headers, params={"q": tag})

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"items", "next_cursor"}
    assert body["next_cursor"] is None
    [item] = body["items"]
    assert set(item) == ITEM_KEYS
    assert item["email"] == admin.email
    assert item["role"] == "admin"
    assert item["status"] == "active"
    assert item["suspension"] is None
    assert "google_sub" not in response.text
    assert f'"{admin.sub}"' not in response.text


async def test_the_list_filters_by_text_status_and_role(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: filtres q, status i role
    admin = await make_admin(client, connection, tag)
    plain = await make_account(client, tag, "plain")
    staff = await make_account(client, tag, "staff")
    await set_column(connection, staff.email, "role", "moderator")
    banned = await make_account(client, tag, "banned")
    await set_column(connection, banned.email, "status", "banned")
    suspended = await make_account(client, tag, "susp")
    assert (
        await suspend(client, admin, await user_id_of(connection, suspended.email))
    ).status_code == 200

    async def emails(**params: str) -> set[str]:
        response = await client.get(
            ADMIN_USERS, headers=admin.headers, params={"q": tag, **params}
        )
        assert response.status_code == 200
        return {item["email"] for item in response.json()["items"]}

    assert await emails() == {
        admin.email,
        plain.email,
        staff.email,
        banned.email,
        suspended.email,
    }
    assert await emails(status="suspended") == {suspended.email}
    assert await emails(status="banned") == {banned.email}
    assert await emails(role="moderator") == {staff.email}
    assert await emails(role="admin", status="active") == {admin.email}
    assert await emails(q=plain.email.upper()) == {plain.email}


async def test_a_blank_text_filter_does_not_filter(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 (review B): q de només espais es tracta com si no hi fos
    admin = await make_admin(client, connection, tag)
    plain = await make_account(client, tag, "plain")

    async def listing(**params: str) -> dict[str, Any]:
        response = await client.get(
            ADMIN_USERS, headers=admin.headers, params={"limit": 100, **params}
        )
        assert response.status_code == 200
        body: dict[str, Any] = response.json()
        return body

    without = await listing()
    blank = await listing(q="   ")

    assert {admin.email, plain.email} <= {i["email"] for i in blank["items"]}
    assert blank == without


async def test_the_text_filter_is_trimmed(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 (review B): q=" text " filtra igual que q="text"
    admin = await make_admin(client, connection, tag)
    plain = await make_account(client, tag, "plain")
    await make_account(client, f"oth{uuid.uuid4().hex[:12]}", "else")

    async def emails(q: str) -> set[str]:
        response = await client.get(ADMIN_USERS, headers=admin.headers, params={"q": q})
        assert response.status_code == 200
        return {item["email"] for item in response.json()["items"]}

    assert await emails(tag) == {admin.email, plain.email}
    assert await emails(f" {tag} ") == await emails(tag)


async def test_a_suspended_item_carries_the_suspension(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: l'objecte suspension (reason, at, by) només si és suspès
    admin = await make_admin(client, connection, tag)
    admin_name = await name_admin(connection, admin, tag)
    target = await make_account(client, tag)
    await suspend(client, admin, await user_id_of(connection, target.email), "Odi")

    response = await client.get(
        ADMIN_USERS, headers=admin.headers, params={"q": target.email}
    )

    [item] = response.json()["items"]
    assert item["status"] == "suspended"
    assert set(item["suspension"]) == {"reason", "at", "by", "by_display_name"}
    assert item["suspension"]["reason"] == "Odi"
    assert item["suspension"]["by"] == await user_id_of(connection, admin.email)
    assert item["suspension"]["by_display_name"] == admin_name
    assert item["suspension"]["at"]


async def test_the_list_gives_a_null_suspender_name_when_the_admin_was_deleted(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 12: admin esborrat (FK SET NULL) -> by i by_display_name nuls
    gone = await make_admin(client, connection, tag)
    viewer = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    await suspend(client, gone, target_id, "Odi")
    gone_id = await user_id_of(connection, gone.email)
    await connection.execute(
        text("DELETE FROM user_identities WHERE user_id = :id"), {"id": gone_id}
    )
    await connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": gone_id})

    response = await client.get(
        ADMIN_USERS, headers=viewer.headers, params={"q": target.email}
    )

    [item] = response.json()["items"]
    assert item["status"] == "suspended"
    assert item["suspension"]["by"] is None
    assert item["suspension"]["by_display_name"] is None
    assert item["suspension"]["reason"] == "Odi"


async def test_the_list_gives_a_null_suspender_name_when_the_admin_has_none(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    admin = await make_admin(client, connection, tag)
    await connection.execute(
        text("UPDATE users SET display_name = NULL WHERE email = :email"),
        {"email": admin.email},
    )
    target = await make_account(client, tag)
    await suspend(client, admin, await user_id_of(connection, target.email))

    response = await client.get(
        ADMIN_USERS, headers=admin.headers, params={"q": target.email}
    )

    [item] = response.json()["items"]
    assert item["suspension"]["by"] == await user_id_of(connection, admin.email)
    assert item["suspension"]["by_display_name"] is None


async def test_deleted_accounts_are_not_listed(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: els esborrats queden fora
    admin = await make_admin(client, connection, tag)
    gone = await make_account(client, tag, "gone")
    await set_column(connection, gone.email, "deleted_at", "now")

    response = await client.get(ADMIN_USERS, headers=admin.headers, params={"q": tag})

    assert [item["email"] for item in response.json()["items"]] == [admin.email]


async def test_the_list_pages_newest_first_with_an_opaque_cursor(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: ordre created_at desc, id desc i paginació amb cursor
    admin = await make_admin(client, connection, tag)
    created = [admin.email]
    for label in ("a", "b", "c", "d"):
        created.append((await make_account(client, tag, label)).email)
    expected = list(reversed(created))

    seen: list[str] = []
    cursor: str | None = None
    for _ in range(5):
        params: dict[str, Any] = {"q": tag, "limit": 2}
        if cursor:
            params["cursor"] = cursor
        response = await client.get(ADMIN_USERS, headers=admin.headers, params=params)
        assert response.status_code == 200
        body = response.json()
        assert len(body["items"]) <= 2
        seen += [item["email"] for item in body["items"]]
        cursor = body["next_cursor"]
        if cursor is None:
            break

    assert seen == expected


async def test_the_default_page_size_is_25(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: limit per defecte 25 (sense q, cap fila de més de 25)
    admin = await make_admin(client, connection, tag)

    response = await client.get(ADMIN_USERS, headers=admin.headers)

    assert response.status_code == 200
    assert len(response.json()["items"]) <= 25


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"limit": 0}, "limit"),
        ({"limit": 101}, "limit"),
        ({"q": "x" * 101}, "q"),
        # ADR-0024: PostgreSQL rebutja el NUL; ha de ser un 422, no un 500
        ({"q": "a\x00b"}, "q"),
        ({"q": "\x00"}, "q"),
        ({"status": "frozen"}, "status"),
        ({"role": "owner"}, "role"),
        ({"cursor": "c" * 257}, "cursor"),
    ],
)
async def test_the_list_rejects_out_of_range_parameters(
    client: AsyncClient,
    connection: AsyncConnection,
    tag: str,
    params: dict[str, Any],
    field: str,
) -> None:
    # TG-78 criteri 1: limits dels paràmetres de consulta
    admin = await make_admin(client, connection, tag)

    response = await client.get(ADMIN_USERS, headers=admin.headers, params=params)

    body = assert_problem(response, 422, "VALIDATION_ERROR")
    assert error_fields(body) == [field]


async def test_the_list_accepts_the_limits_of_the_parameters(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    admin = await make_admin(client, connection, tag)

    for params in ({"limit": 1}, {"limit": 100}, {"q": "x" * 100}):
        response = await client.get(ADMIN_USERS, headers=admin.headers, params=params)
        assert response.status_code == 200, params


async def test_a_malformed_cursor_is_a_422_invalid_user_cursor(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 1: cursor que l'API no ha emès
    admin = await make_admin(client, connection, tag)

    response = await client.get(
        ADMIN_USERS, headers=admin.headers, params={"cursor": "not-a-cursor"}
    )

    assert_problem(response, 422, "INVALID_USER_CURSOR")


# ------------------------------------------------------------------- suspend


async def test_an_admin_suspends_an_account(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 2 i 3: el servidor posa l'hora UTC i l'admin de la sessió
    admin = await make_admin(client, connection, tag)
    admin_name = await name_admin(connection, admin, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)

    response = await client.put(
        f"{ADMIN_USERS}/{target_id}/suspension",
        headers=admin.headers,
        json={"reason": "  Spam repetit  "},
    )

    assert response.status_code == 200
    body = response.json()
    assert set(body) == ITEM_KEYS
    assert body["id"] == target_id
    assert body["email"] == target.email
    assert body["status"] == "suspended"
    assert body["suspension"]["reason"] == "Spam repetit"
    assert body["suspension"]["by"] == await user_id_of(connection, admin.email)
    assert set(body["suspension"]) == {"reason", "at", "by", "by_display_name"}
    assert body["suspension"]["by_display_name"] == admin_name
    assert body["suspension"]["at"].endswith(("Z", "+00:00"))
    assert "google_sub" not in response.text
    assert f'"{target.sub}"' not in response.text


async def test_the_suspension_is_saved_in_the_database(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 3: l'estat es desa
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)

    await suspend(client, admin, target_id, "Odi")

    row = (
        await connection.execute(
            text(
                "SELECT status, suspension_reason, suspended_by IS NOT NULL "
                "FROM users WHERE id = :id"
            ),
            {"id": target_id},
        )
    ).one()
    assert tuple(row) == ("suspended", "Odi", True)


async def test_the_client_cannot_set_who_suspends_nor_when(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 3: suspended_at i suspended_by del cos s'ignoren
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    other = await user_id_of(
        connection, (await make_account(client, tag, "other")).email
    )

    response = await client.put(
        f"{ADMIN_USERS}/{target_id}/suspension",
        headers=admin.headers,
        json={
            "reason": "Spam",
            "suspended_at": "2001-01-01T00:00:00Z",
            "suspended_by": other,
        },
    )

    assert response.status_code == 200
    suspension = response.json()["suspension"]
    assert suspension["by"] == await user_id_of(connection, admin.email)
    assert suspension["at"] != "2001-01-01T00:00:00Z"
    assert not suspension["at"].startswith("2001")


@pytest.mark.parametrize(
    "body",
    [{"reason": ""}, {"reason": "   "}, {"reason": "x" * 2001}, {}, {"reason": 5}],
)
async def test_an_invalid_reason_is_a_422_on_the_reason_field(
    client: AsyncClient,
    connection: AsyncConnection,
    tag: str,
    body: dict[str, Any],
) -> None:
    # TG-78 criteri 4: motiu obligatori; l'HTTP només talla abusos (>2000)
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)

    response = await client.put(
        f"{ADMIN_USERS}/{target_id}/suspension", headers=admin.headers, json=body
    )

    problem = assert_problem(response, 422, "VALIDATION_ERROR")
    assert error_fields(problem) == ["reason"]
    listing = await client.get(
        ADMIN_USERS, headers=admin.headers, params={"q": target.email}
    )
    assert listing.json()["items"][0]["status"] == "active"


async def test_a_reason_of_500_characters_is_accepted(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)

    response = await suspend(
        client, admin, await user_id_of(connection, target.email), "x" * 500
    )

    assert response.status_code == 200
    assert response.json()["suspension"]["reason"] == "x" * 500


async def test_the_length_limit_is_decided_on_the_cleaned_reason(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 review PR #217: 500 caràcters visibles + invisibles s'accepten
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    reason = "x" * 500 + "\u200b" * 10

    response = await suspend(
        client, admin, await user_id_of(connection, target.email), reason
    )

    assert response.status_code == 200
    assert response.json()["suspension"]["reason"] == "x" * 500


async def test_a_reason_over_500_visible_characters_is_suspension_reason_too_long(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)

    response = await suspend(
        client, admin, await user_id_of(connection, target.email), "x" * 501
    )

    assert_problem(response, 422, "SUSPENSION_REASON_TOO_LONG")


async def test_a_reason_of_only_invisible_characters_is_suspension_reason_empty(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)

    response = await suspend(client, admin, target_id, "\u200b\u200b")

    assert_problem(response, 422, "SUSPENSION_REASON_EMPTY")
    listing = await client.get(
        ADMIN_USERS, headers=admin.headers, params={"q": target.email}
    )
    assert listing.json()["items"][0]["status"] == "active"


@pytest.mark.parametrize("verb", ["put", "delete"])
async def test_a_user_id_that_is_not_a_uuid_is_a_422(
    client: AsyncClient, connection: AsyncConnection, tag: str, verb: str
) -> None:
    admin = await make_admin(client, connection, tag)

    response = await getattr(client, verb)(
        f"{ADMIN_USERS}/not-a-uuid/suspension",
        headers=admin.headers,
        **({"json": {"reason": "x"}} if verb == "put" else {}),
    )

    problem = assert_problem(response, 422, "VALIDATION_ERROR")
    assert error_fields(problem) == ["user_id"]


async def test_an_unreadable_suspension_body_is_a_documented_400(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # A body that is not JSON is answered 400 by FastAPI, so the operation must
    # document it as problem+json, as every operation with a body (review PR #217).
    admin = await make_admin(client, connection, tag)

    response = await client.put(
        f"{ADMIN_USERS}/{uuid.uuid4()}/suspension",
        headers={**admin.headers, "Content-Type": "application/json"},
        content=b"\xa5d)\x9c",
    )

    assert_problem(response, 400, "HTTP_400")
    operation = create_app().openapi()["paths"][
        f"{ADMIN_USERS}/{{user_id}}/suspension"
    ]["put"]
    content = operation["responses"]["400"]["content"]
    assert list(content) == ["application/problem+json"]


@pytest.mark.parametrize("verb", ["put", "delete"])
async def test_an_unknown_account_is_a_404(
    client: AsyncClient, connection: AsyncConnection, tag: str, verb: str
) -> None:
    admin = await make_admin(client, connection, tag)

    response = await getattr(client, verb)(
        f"{ADMIN_USERS}/{uuid.uuid4()}/suspension",
        headers=admin.headers,
        **({"json": {"reason": "x"}} if verb == "put" else {}),
    )

    assert_problem(response, 404, USER_NOT_FOUND)


@pytest.mark.parametrize("verb", ["put", "delete"])
async def test_a_deleted_account_is_a_404(
    client: AsyncClient, connection: AsyncConnection, tag: str, verb: str
) -> None:
    admin = await make_admin(client, connection, tag)
    gone = await make_account(client, tag, "gone")
    gone_id = await user_id_of(connection, gone.email)
    await set_column(connection, gone.email, "deleted_at", "now")

    response = await getattr(client, verb)(
        f"{ADMIN_USERS}/{gone_id}/suspension",
        headers=admin.headers,
        **({"json": {"reason": "x"}} if verb == "put" else {}),
    )

    assert_problem(response, 404, USER_NOT_FOUND)


async def test_an_admin_cannot_suspend_itself(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 5
    admin = await make_admin(client, connection, tag)

    response = await suspend(client, admin, await user_id_of(connection, admin.email))

    assert_problem(response, 409, "CANNOT_SUSPEND_SELF")


async def test_an_admin_cannot_suspend_another_admin(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 5
    admin = await make_admin(client, connection, tag)
    other = await make_admin(client, connection, f"{tag}x")

    response = await suspend(client, admin, await user_id_of(connection, other.email))

    assert_problem(response, 409, "CANNOT_SUSPEND_ADMIN")


async def test_suspending_twice_is_a_409_and_keeps_the_first_reason(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 5: el motiu no canvia
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    await suspend(client, admin, target_id, "Primer")

    response = await suspend(client, admin, target_id, "Segon")

    assert_problem(response, 409, "ACCOUNT_ALREADY_SUSPENDED")
    listing = await client.get(
        ADMIN_USERS, headers=admin.headers, params={"q": target.email}
    )
    assert listing.json()["items"][0]["suspension"]["reason"] == "Primer"


async def test_a_banned_account_cannot_be_suspended(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 5
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    await set_column(connection, target.email, "status", "banned")

    response = await suspend(client, admin, target_id)

    assert_problem(response, 409, "ACCOUNT_NOT_SUSPENDABLE")


# ---------------------------------------------------------------- reactivate


async def test_an_admin_reactivates_a_suspended_account(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 8: reactivació, camps de suspensió esborrats
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    await suspend(client, admin, target_id)

    response = await client.delete(
        f"{ADMIN_USERS}/{target_id}/suspension", headers=admin.headers
    )

    assert response.status_code == 200
    body = response.json()
    assert set(body) == ITEM_KEYS
    assert body["id"] == target_id
    assert body["status"] == "active"
    assert body["suspension"] is None
    row = (
        await connection.execute(
            text(
                "SELECT status, suspension_reason, suspended_at, suspended_by "
                "FROM users WHERE id = :id"
            ),
            {"id": target_id},
        )
    ).one()
    assert tuple(row) == ("active", None, None, None)


async def test_the_reactivated_account_can_log_in_again(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 8
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    await suspend(client, admin, target_id)
    await client.delete(f"{ADMIN_USERS}/{target_id}/suspension", headers=admin.headers)

    response = await google_login(client, target.sub, target.email)

    assert response.status_code == 200


async def test_reactivating_an_active_account_is_a_200_without_changes(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 8: idempotent
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)

    response = await client.delete(
        f"{ADMIN_USERS}/{target_id}/suspension", headers=admin.headers
    )

    assert response.status_code == 200
    assert response.json()["status"] == "active"
    assert response.json()["suspension"] is None


async def test_a_banned_account_cannot_be_reactivated(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 8
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    await set_column(connection, target.email, "status", "banned")

    response = await client.delete(
        f"{ADMIN_USERS}/{target_id}/suspension", headers=admin.headers
    )

    assert_problem(response, 409, "ACCOUNT_NOT_SUSPENDABLE")


# ------------------------------------------- effect of a suspension (6 and 7)


async def test_after_a_suspension_the_old_access_token_is_a_401(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 6: sessions revocades
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    assert (
        await client.get("/api/users/me", headers=target.headers)
    ).status_code == 200

    await suspend(client, admin, await user_id_of(connection, target.email))

    response = await client.get("/api/users/me", headers=target.headers)
    assert_problem(response, 401, INVALID_SESSION)


async def test_after_a_suspension_a_new_google_login_is_a_403(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 6
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    await suspend(client, admin, await user_id_of(connection, target.email))

    response = await google_login(client, target.sub, target.email)

    assert_problem(response, 403, ACCOUNT_SUSPENDED)


async def test_after_a_suspension_the_old_refresh_token_is_a_401(
    client: AsyncClient, connection: AsyncConnection, tag: str
) -> None:
    # TG-78 criteri 6
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    await suspend(client, admin, await user_id_of(connection, target.email))

    response = await client.post(
        "/api/auth/refresh",
        json={"refresh_token": target.tokens["refresh_token"]},
    )

    assert_problem(response, 401, INVALID_SESSION)


async def test_a_suspension_publishes_the_revocation_of_the_sessions(
    client: AsyncClient, connection: AsyncConnection, redis: Redis, tag: str
) -> None:
    # TG-78 criteri 6 i ADR-0030: el pub/sub tanca els sockets de l'usuari
    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    pubsub = RedisPubSub(redis)

    async with pubsub.subscribe(revocation_channel(target.sub)) as messages:
        response = await suspend(client, admin, target_id)
        assert response.status_code == 200
        message = await asyncio.wait_for(anext(messages), 2.0)

    assert json.loads(message) == {"sid": None}


async def test_a_suspended_moderator_is_rejected_by_require_role(
    client: AsyncClient,
    connection: AsyncConnection,
    monkeypatch: pytest.MonkeyPatch,
    tag: str,
) -> None:
    # TG-78 criteri 7: el rol no la salva. La sessió no es revoca (Redis cau) perquè
    # el moderator arribi fins a require_role i sigui aquest qui el rebutgi.
    async def redis_is_down(self: RedisSessionStore, sub: str) -> None:
        raise ExternalServiceError("REDIS_UNAVAILABLE")

    admin = await make_admin(client, connection, tag)
    staff = await make_account(client, tag, "mod")
    await set_column(connection, staff.email, "role", "moderator")
    assert (
        await client.get("/api/_probe/staff", headers=staff.headers)
    ).status_code == 200
    monkeypatch.setattr(RedisSessionStore, "revoke_all", redis_is_down)

    await suspend(client, admin, await user_id_of(connection, staff.email))

    response = await client.get("/api/_probe/staff", headers=staff.headers)
    assert_problem(response, 403, ACCOUNT_SUSPENDED)


async def test_if_redis_fails_while_revoking_the_suspension_is_kept(
    client: AsyncClient,
    connection: AsyncConnection,
    monkeypatch: pytest.MonkeyPatch,
    tag: str,
) -> None:
    # TG-78 criteri 6: la revocació és de millor esforç; el compte queda suspès
    async def redis_is_down(self: RedisSessionStore, sub: str) -> None:
        raise ExternalServiceError("REDIS_UNAVAILABLE")

    admin = await make_admin(client, connection, tag)
    target = await make_account(client, tag)
    target_id = await user_id_of(connection, target.email)
    monkeypatch.setattr(RedisSessionStore, "revoke_all", redis_is_down)

    response = await suspend(client, admin, target_id)

    assert response.status_code == 200
    assert response.json()["status"] == "suspended"
    status = await connection.scalar(
        text("SELECT status FROM users WHERE id = :id"), {"id": target_id}
    )
    assert status == "suspended"
    login = await google_login(client, target.sub, target.email)
    assert_problem(login, 403, ACCOUNT_SUSPENDED)


# ----------------------------------------------------------- concurrent writes


class _GatedUsers:
    """Makes the first two reads of an account wait for each other.

    Both admins have read the account (still active) before either saves, which
    is the interleaving the conditional update has to survive. Later reads (the
    reload after a lost race) are not held.
    """

    def __init__(self, inner: SqlUserRepository) -> None:
        self._inner = inner
        self._barrier = asyncio.Barrier(2)
        self._reads = 0

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        user = await self._inner.get_by_id(user_id)
        self._reads += 1
        if self._reads <= 2:
            await asyncio.wait_for(self._barrier.wait(), timeout=10)
        return user

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


@pytest.fixture
async def race(
    google_certs: respx.Route, redis: Redis, tag: str
) -> AsyncIterator[tuple[AsyncClient, AsyncEngine]]:
    """A client on a real pool (committed rows), cleaned by the test's tag."""
    engine = create_async_engine(DatabaseSettings().database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    users = build_user_service(factory)
    try:
        async with httpx.AsyncClient() as google:
            app: FastAPI = create_app()
            app.state.user_service = users
            app.state.user_admin_service = UserAdminService(
                _GatedUsers(SqlUserRepository(factory)),
                SqlUserAdminRepository(factory),
                RedisSessionStore(redis, RedisPubSub(redis)),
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
                yield http, engine
    finally:
        async with engine.begin() as connection:
            pattern = {"p": f"{tag}%"}
            await connection.execute(
                text(
                    "DELETE FROM user_identities WHERE user_id IN "
                    "(SELECT id FROM users WHERE email LIKE :p)"
                ),
                pattern,
            )
            await connection.execute(
                text("DELETE FROM users WHERE email LIKE :p"), pattern
            )
        await engine.dispose()


async def test_two_concurrent_suspensions_one_wins_and_the_other_is_a_409(
    race: tuple[AsyncClient, AsyncEngine], tag: str
) -> None:
    # TG-78 (review A): dos admins suspenen alhora l'mateix compte (tots dos han
    # llegit "actiu" abans de desar) -> un 200 i l'altre 409
    # ACCOUNT_ALREADY_SUSPENDED; el motiu desat és el del 200
    client, engine = race
    admin = await make_account(client, tag, "admin")
    target = await make_account(client, tag)
    async with engine.begin() as connection:
        await set_column(connection, admin.email, "role", "admin")
    async with engine.connect() as connection:
        target_id = await user_id_of(connection, target.email)

    first, second = await asyncio.gather(
        suspend(client, admin, target_id, "Motiu A"),
        suspend(client, admin, target_id, "Motiu B"),
    )

    assert sorted([first.status_code, second.status_code]) == [200, 409]
    winner, loser = (first, second) if first.status_code == 200 else (second, first)
    assert_problem(loser, 409, "ACCOUNT_ALREADY_SUSPENDED")
    async with engine.connect() as connection:
        saved = (
            await connection.execute(
                text("SELECT status, suspension_reason FROM users WHERE id = :id"),
                {"id": target_id},
            )
        ).one()
    assert saved[0] == "suspended"
    assert saved[1] == winner.json()["suspension"]["reason"]
    assert saved[1] in {"Motiu A", "Motiu B"}
