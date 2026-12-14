"""Notification preferences API with PostgreSQL and Redis for real (TG-74, tasca
675).

Only Google is simulated (respx + a throwaway RSA key); the app is wired as the
lifespan does it, with the real session store, user repository and tables. Every
test runs in a transaction that is rolled back.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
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
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import (
    ACCOUNT_DELETED,
    ACCOUNT_SUSPENDED,
    INVALID_SESSION,
)
from app.infrastructure.auth.google_verifier import (
    GOOGLE_CERTS_URL,
    GoogleJwksVerifier,
)
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions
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
URL = "/api/users/me/notification-preferences"
COUNT_ROWS = text("SELECT count(*) FROM notification_preferences")
COUNT_ROWS_OF = text(
    "SELECT count(*) FROM notification_preferences WHERE user_id = :user_id"
)
ALL_CATEGORIES = ["lunar", "solar", "meteor_shower", "launch"]
SWITCHES = ("new_followers", "photo_votes", "daily_image", "direct_messages")
ALL_ON = dict.fromkeys(SWITCHES, True)
# What an app not updated yet still sends: accepted and never stored (TG-875).
OLD_LOCATION = {"latitude": 41.3874, "longitude": 2.1686, "radius_km": 50}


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
    # Each commit of the app becomes a savepoint of the test's transaction.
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
        # The preference service is built per request from this session factory.
        app.state.session_factory = factory
        app.state.redis = redis
        app.state.redis_subscriptions = RedisSubscriptions(redis, queue_size=100)
        app.state.user_service = users
        app.state.auth_service = AuthService(
            GoogleJwksVerifier(google, [CLIENT_ID]),
            JwtTokenCodec("n" * 40),
            RedisSessionStore(redis, RedisPubSub(redis)),
            UserAccountGateway(users),
            SessionDurations(access_seconds=900, refresh_seconds=2_592_000),
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield http


class Account:
    """A logged-in user: its auth headers, its email and its internal id."""

    def __init__(self, headers: dict[str, str], email: str, user_id: str) -> None:
        self.headers = headers
        self.email = email
        self.user_id = user_id


async def login(client: AsyncClient, name: str = "Anna") -> Account:
    sub = f"it-notif-{uuid.uuid4().hex}"
    email = f"{sub}@example.test"
    id_token = token(sub=sub, email=email, name=name)
    response = await client.post("/api/auth/google", json={"id_token": id_token})
    tokens: dict[str, Any] = response.json()
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}
    me = await client.get("/api/users/me", headers=headers)
    return Account(headers, email, me.json()["id"])


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


def assert_field_error(response: Response, field: str) -> None:
    """422 VALIDATION_ERROR with an ``errors[]`` entry for ``field`` (or one of
    its items, ``field.0``)."""
    assert_problem(response, 422, "VALIDATION_ERROR")
    fields = [error["field"] for error in response.json()["errors"]]
    assert any(f == field or f.startswith(f"{field}.") for f in fields), fields


def body(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "categories": ["lunar", "meteor_shower"],
        "lead_times": ["1d", "7d"],
        **ALL_ON,
    }
    payload.update(overrides)
    return payload


def saved(**overrides: Any) -> dict[str, Any]:
    """The response to ``body(**overrides)``: the location is always empty."""
    return {**body(**overrides), "location": None}


async def count(connection: AsyncConnection) -> int:
    return int((await connection.execute(COUNT_ROWS)).scalar_one())


async def count_of(connection: AsyncConnection, user_id: str) -> int:
    result = await connection.execute(COUNT_ROWS_OF, {"user_id": uuid.UUID(user_id)})
    return int(result.scalar_one())


# --- 401 / 403 ------------------------------------------------------------------


@pytest.mark.parametrize("method", ["GET", "PUT"])
@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-header"),
        pytest.param({"Authorization": "Bearer forged"}, id="forged-token"),
    ],
)
async def test_without_a_valid_session_is_a_401(
    client: AsyncClient,
    connection: AsyncConnection,
    method: str,
    headers: dict[str, str],
) -> None:
    # TG-74: endpoints privats sense sessió o amb sessió invàlida
    before = await count(connection)

    response = await client.request(
        method, URL, json=body() if method == "PUT" else None, headers=headers
    )

    assert_problem(response, 401, INVALID_SESSION)
    assert await count(connection) == before


@pytest.mark.parametrize("method", ["GET", "PUT"])
@pytest.mark.parametrize(
    ("update", "code"),
    [
        pytest.param("status = 'suspended'", ACCOUNT_SUSPENDED, id="suspended"),
        pytest.param("deleted_at = now()", ACCOUNT_DELETED, id="deleted"),
    ],
)
async def test_an_unusable_account_is_a_403_and_saves_nothing(
    client: AsyncClient,
    connection: AsyncConnection,
    method: str,
    update: str,
    code: str,
) -> None:
    # TG-74: compte suspès o esborrat
    account = await login(client)
    await connection.execute(
        text(f"UPDATE users SET {update} WHERE email = :e"), {"e": account.email}
    )

    response = await client.request(
        method,
        URL,
        json=body() if method == "PUT" else None,
        headers=account.headers,
    )

    assert_problem(response, 403, code)
    assert await count_of(connection, account.user_id) == 0


# --- 422 (one per rule) -----------------------------------------------------------


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        pytest.param(
            {"categories": ["lunar", "comet"]}, "categories", id="unknown-category"
        ),
        pytest.param(
            {"lead_times": ["1d", "2d"]}, "lead_times", id="unknown-lead-time"
        ),
        pytest.param(
            {"categories": ["lunar", "lunar"]}, "categories", id="duplicate-category"
        ),
        pytest.param(
            {"lead_times": ["1d", "1d"]}, "lead_times", id="duplicate-lead-time"
        ),
        pytest.param({"lead_times": []}, "lead_times", id="no-lead-times"),
        pytest.param(
            {"location": {"longitude": 2.0, "radius_km": 10}},
            "location.latitude",
            id="location-without-latitude",
        ),
        pytest.param(
            {"location": {"latitude": 41.0, "radius_km": 10}},
            "location.longitude",
            id="location-without-longitude",
        ),
        pytest.param(
            {"location": {"latitude": 41.0, "longitude": 2.0}},
            "location.radius_km",
            id="location-without-radius",
        ),
        pytest.param(
            {"location": {"latitude": 90.1, "longitude": 2.0, "radius_km": 10}},
            "location.latitude",
            id="latitude-too-high",
        ),
        pytest.param(
            {"location": {"latitude": -90.1, "longitude": 2.0, "radius_km": 10}},
            "location.latitude",
            id="latitude-too-low",
        ),
        pytest.param(
            {"location": {"latitude": 41.0, "longitude": 180.1, "radius_km": 10}},
            "location.longitude",
            id="longitude-too-high",
        ),
        pytest.param(
            {"location": {"latitude": 41.0, "longitude": -180.1, "radius_km": 10}},
            "location.longitude",
            id="longitude-too-low",
        ),
        pytest.param(
            {"location": {"latitude": 41.0, "longitude": 2.0, "radius_km": 0}},
            "location.radius_km",
            id="radius-zero",
        ),
        pytest.param(
            {"location": {"latitude": 41.0, "longitude": 2.0, "radius_km": 20001}},
            "location.radius_km",
            id="radius-too-big",
        ),
        pytest.param({"new_followers": "no"}, "new_followers", id="text-switch"),
        pytest.param({"direct_messages": 0}, "direct_messages", id="number-switch"),
        pytest.param({"colour": "blue"}, "colour", id="extra-field"),
        pytest.param({"id": str(uuid.uuid7())}, "id", id="extra-id"),
        pytest.param({"user_id": str(uuid.uuid7())}, "user_id", id="extra-user-id"),
    ],
)
async def test_put_with_invalid_data_is_a_422_with_the_field_and_saves_nothing(
    client: AsyncClient,
    connection: AsyncConnection,
    overrides: dict[str, Any],
    field: str,
) -> None:
    # TG-74: 422 RFC 9457 amb errors[] per camp
    account = await login(client)

    response = await client.put(URL, json=body(**overrides), headers=account.headers)

    assert_field_error(response, field)
    assert await count_of(connection, account.user_id) == 0


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"categories": []}, id="no-categories-with-lead-times"),
        pytest.param({"categories": [], "lead_times": []}, id="nothing-at-all"),
        pytest.param({"location": None}, id="no-location"),
        pytest.param({"location": OLD_LOCATION}, id="old-app-location"),
        pytest.param(
            {"location": {"latitude": -90, "longitude": 180, "radius_km": 1}},
            id="lower-limits",
        ),
        pytest.param(
            {"location": {"latitude": 90, "longitude": -180, "radius_km": 20000}},
            id="upper-limits",
        ),
    ],
)
async def test_put_with_valid_edge_cases_is_a_200(
    client: AsyncClient, overrides: dict[str, Any]
) -> None:
    # TG-74: sense categories es permet (i lead_times pot ser buit); límits inclosos
    account = await login(client)

    response = await client.put(URL, json=body(**overrides), headers=account.headers)

    assert response.status_code == 200, response.text
    assert response.json() == saved(**overrides)


# --- GET -----------------------------------------------------------------------


async def test_get_without_a_stored_preference_returns_the_defaults_and_creates_no_row(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-74: valors per defecte sense fila
    account = await login(client)
    before = await count(connection)

    response = await client.get(URL, headers=account.headers)

    assert response.status_code == 200, response.text
    payload = response.json()
    assert sorted(payload["categories"]) == sorted(ALL_CATEGORIES)
    assert payload["lead_times"] == ["1d"]
    assert payload["location"] is None
    assert {name: payload[name] for name in SWITCHES} == ALL_ON
    assert set(payload) == {"categories", "lead_times", "location", *SWITCHES}
    assert await count(connection) == before
    assert await count_of(connection, account.user_id) == 0


async def test_get_after_put_returns_what_was_saved(client: AsyncClient) -> None:
    # TG-74
    account = await login(client)
    sent = body(categories=["launch"], lead_times=["1h"], photo_votes=False)
    assert (
        await client.put(URL, json=sent, headers=account.headers)
    ).status_code == 200

    response = await client.get(URL, headers=account.headers)

    assert response.status_code == 200
    assert response.json() == {**sent, "location": None}


# --- PUT -----------------------------------------------------------------------


async def test_put_returns_the_saved_preference_without_id_nor_dates(
    client: AsyncClient,
) -> None:
    # TG-74
    account = await login(client)

    response = await client.put(URL, json=body(), headers=account.headers)

    assert response.status_code == 200, response.text
    assert response.json() == saved()


async def test_put_twice_with_the_same_body_is_idempotent(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-74: idempotent, una sola fila
    account = await login(client)

    first = await client.put(URL, json=body(), headers=account.headers)
    second = await client.put(URL, json=body(), headers=account.headers)

    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert await count_of(connection, account.user_id) == 1


async def test_put_replaces_everything_and_does_not_merge(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-74: semàntica PUT; la fila es manté (mateix id)
    account = await login(client)
    await client.put(URL, json=body(), headers=account.headers)
    row_id = (
        await connection.execute(
            text("SELECT id FROM notification_preferences WHERE user_id = :u"),
            {"u": uuid.UUID(account.user_id)},
        )
    ).scalar_one()
    replacement = body(categories=["solar"], lead_times=["1h"], daily_image=False)

    response = await client.put(URL, json=replacement, headers=account.headers)

    assert response.status_code == 200
    expected = {**replacement, "location": None}
    assert response.json() == expected
    assert (await client.get(URL, headers=account.headers)).json() == expected
    assert await count_of(connection, account.user_id) == 1
    assert (
        await connection.execute(
            text("SELECT id FROM notification_preferences WHERE user_id = :u"),
            {"u": uuid.UUID(account.user_id)},
        )
    ).scalar_one() == row_id


async def test_the_user_comes_from_the_session_and_users_do_not_see_each_other(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-74: l'usuari surt de la sessió
    mine = await login(client, "Anna")
    other = await login(client, "Berta")
    other_body = body(categories=["launch"], lead_times=["1h"])
    await client.put(URL, json=other_body, headers=other.headers)

    await client.put(URL, json=body(), headers=mine.headers)

    assert (await client.get(URL, headers=mine.headers)).json() == saved()
    assert (await client.get(URL, headers=other.headers)).json() == {
        **other_body,
        "location": None,
    }
    assert await count_of(connection, mine.user_id) == 1
    assert await count_of(connection, other.user_id) == 1


async def test_a_user_id_in_the_body_cannot_write_the_preference_of_another_user(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-74: user_id al cos -> 422 i la fila de l'altre intacta
    mine = await login(client, "Anna")
    other = await login(client, "Berta")
    other_body = body(categories=["launch"], lead_times=["1h"])
    await client.put(URL, json=other_body, headers=other.headers)

    response = await client.put(
        URL, json=body(user_id=other.user_id), headers=mine.headers
    )

    assert_field_error(response, "user_id")
    assert (await client.get(URL, headers=other.headers)).json() == {
        **other_body,
        "location": None,
    }
    assert await count_of(connection, mine.user_id) == 0


async def test_tg875_an_old_app_saving_does_not_turn_the_switches_back_on(
    client: AsyncClient,
) -> None:
    account = await login(client)
    await client.put(URL, json=body(new_followers=False), headers=account.headers)
    old_body = {
        "categories": ["solar"],
        "lead_times": ["1d"],
        "location": OLD_LOCATION,
    }

    response = await client.put(URL, json=old_body, headers=account.headers)

    assert response.status_code == 200, response.text
    assert response.json() == saved(
        categories=["solar"], lead_times=["1d"], new_followers=False
    )
