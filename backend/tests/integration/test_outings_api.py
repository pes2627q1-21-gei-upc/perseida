"""Outings API with PostgreSQL and Redis for real (TG-629, task #639).

Only Google is simulated (respx + a throwaway RSA key); the app is wired as the
lifespan does it, with the real session store, user repository and tables.
"""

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
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.domain.outings.errors import (
    OUTING_DESCRIPTION_TOO_LONG,
    OUTING_ENDS_BEFORE_START,
    OUTING_EVENT_NOT_FOUND,
    OUTING_FORBIDDEN,
    OUTING_NOT_FOUND,
    OUTING_PLACE_INVALID,
    OUTING_STARTS_IN_PAST,
    OUTING_TITLE_EMPTY,
    OUTING_TITLE_TOO_LONG,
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
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

PROBLEM_JSON = "application/problem+json"
OUTINGS = "/api/outings"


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


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_schema_at_head: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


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
        app.state.session_factory = factory
        app.state.user_service = users
        # The events endpoints (criterion 5) read the cache; no source is called.
        app.state.event_sources = []
        app.state.redis = redis
        app.state.redis_subscriptions = RedisSubscriptions(redis, queue_size=100)
        app.state.cache_default_ttl_seconds = 60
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


async def login_headers(client: AsyncClient, name: str = "Anna") -> dict[str, str]:
    sub = f"it-outings-{uuid.uuid4().hex}"
    id_token = token(sub=sub, email=f"{sub}@example.test", name=name)
    response = await client.post("/api/auth/google", json={"id_token": id_token})
    tokens: dict[str, Any] = response.json()
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


def _iso(moment: datetime) -> str:
    return moment.isoformat()


def body(**overrides: Any) -> dict[str, Any]:
    start = datetime.now(UTC) + timedelta(days=1)
    payload: dict[str, Any] = {
        "title": "Perseides al Montsec",
        "description": "Portem termos.",
        "starts_at": _iso(start),
        "ends_at": _iso(start + timedelta(hours=3)),
        "location": {"latitude": 42.0517, "longitude": 0.7296},
        "event_id": None,
    }
    payload.update(overrides)
    return payload


async def _event_id(connection: AsyncConnection) -> str:
    now = datetime.now(UTC)
    result = await connection.execute(
        text(
            "INSERT INTO astronomical_events"
            " (source, external_id, title, summary, category, starts_at, ends_at)"
            " VALUES ('catalog', :external_id, 'Perseides', 'Pluja', 'meteor_shower',"
            " :starts_at, :ends_at) RETURNING id"
        ),
        {
            "external_id": f"it-outings-{uuid.uuid4().hex}",
            "starts_at": now,
            "ends_at": now + timedelta(days=3),
        },
    )
    return str(result.scalar_one())


async def _create(
    client: AsyncClient, headers: dict[str, str], **overrides: Any
) -> Any:
    response = await client.post(OUTINGS, json=body(**overrides), headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


# --- 401 ------------------------------------------------------------------------

ANY_ID = str(uuid.uuid7())


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", OUTINGS),
        ("GET", OUTINGS),
        ("GET", f"{OUTINGS}/{ANY_ID}"),
        ("PATCH", f"{OUTINGS}/{ANY_ID}"),
        ("DELETE", f"{OUTINGS}/{ANY_ID}"),
        ("PUT", f"{OUTINGS}/{ANY_ID}/participation"),
        ("DELETE", f"{OUTINGS}/{ANY_ID}/participation"),
    ],
    # ANY_ID changes on every import: the ids must not depend on it (xdist).
    ids=["create", "list", "get", "patch", "delete", "join", "leave"],
)
async def test_every_endpoint_requires_a_session(
    client: AsyncClient, method: str, path: str
) -> None:
    # TG-629 criteri 4: 401 sense sessió vàlida
    response = await client.request(method, path, json=body())

    assert_problem(response, 401, INVALID_SESSION)


# --- create ---------------------------------------------------------------------


async def test_create_returns_201_with_the_outing_and_its_author(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-629 criteri 1
    headers = await login_headers(client, "Anna")
    event_id = await _event_id(connection)

    response = await client.post(OUTINGS, json=body(event_id=event_id), headers=headers)

    assert response.status_code == 201
    created = response.json()
    assert uuid.UUID(created["id"]).version == 7
    assert created["title"] == "Perseides al Montsec"
    assert created["description"] == "Portem termos."
    assert created["location"] == {"latitude": 42.0517, "longitude": 0.7296}
    assert created["event_id"] == event_id
    assert created["author"]["display_name"] == "Anna"
    assert set(created["author"]) == {"id", "display_name", "avatar_url"}
    assert response.headers["location"] == f"{OUTINGS}/{created['id']}"


async def test_create_without_description_nor_event(client: AsyncClient) -> None:
    headers = await login_headers(client)
    payload = body()
    del payload["description"]
    del payload["event_id"]

    response = await client.post(OUTINGS, json=payload, headers=headers)

    assert response.status_code == 201
    assert response.json()["description"] == ""
    assert response.json()["event_id"] is None


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"title": "   "}, OUTING_TITLE_EMPTY),
        (
            {
                "starts_at": _iso(datetime.now(UTC) + timedelta(days=2)),
                "ends_at": _iso(datetime.now(UTC) + timedelta(days=1)),
            },
            OUTING_ENDS_BEFORE_START,
        ),
        (
            {
                "starts_at": _iso(datetime.now(UTC) - timedelta(hours=1)),
                "ends_at": _iso(datetime.now(UTC) + timedelta(hours=1)),
            },
            OUTING_STARTS_IN_PAST,
        ),
        ({"event_id": str(uuid.uuid7())}, OUTING_EVENT_NOT_FOUND),
        # Decisió de Raquel (17/11/2026): la longitud la mira el domini, amb el codi
        ({"title": "a" * 121}, OUTING_TITLE_TOO_LONG),
        ({"description": "a" * 2001}, OUTING_DESCRIPTION_TOO_LONG),
    ],
)
async def test_create_with_invalid_data_is_422(
    client: AsyncClient, overrides: dict[str, Any], code: str
) -> None:
    # TG-629 criteri 1: 422 RFC 9457 amb un codi estable
    headers = await login_headers(client)

    response = await client.post(OUTINGS, json=body(**overrides), headers=headers)

    assert_problem(response, 422, code)


@pytest.mark.parametrize(
    "overrides",
    [
        {"location": {"latitude": 91, "longitude": 0}},
        {"location": {"latitude": 0, "longitude": -181}},
        {"location": None},
        {"starts_at": "2026-12-01T22:00:00"},
        {"starts_at": "not a date"},
    ],
)
async def test_create_with_a_malformed_body_is_422(
    client: AsyncClient, overrides: dict[str, Any]
) -> None:
    headers = await login_headers(client)

    response = await client.post(OUTINGS, json=body(**overrides), headers=headers)

    assert response.status_code == 422
    assert response.headers["content-type"].startswith(PROBLEM_JSON)


async def test_the_length_is_measured_after_cleaning(client: AsyncClient) -> None:
    # 120 caràcters útils amb blancs als extrems: el domini els treu abans de mesurar
    headers = await login_headers(client)

    response = await client.post(
        OUTINGS, json=body(title=f"   {'a' * 120}   "), headers=headers
    )

    assert response.status_code == 201
    assert response.json()["title"] == "a" * 120


# --- list and get ---------------------------------------------------------------


async def test_list_filters_by_event_and_by_mine(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-629 criteri 2 i decisió de Raquel (?mine=true)
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    event_id = await _event_id(connection)
    soon = datetime.now(UTC) + timedelta(hours=2)
    linked = await _create(
        client,
        anna,
        event_id=event_id,
        starts_at=_iso(soon + timedelta(hours=1)),
        ends_at=_iso(soon + timedelta(hours=2)),
    )
    of_biel = await _create(
        client, biel, starts_at=_iso(soon), ends_at=_iso(soon + timedelta(hours=1))
    )

    everything = await client.get(OUTINGS, params={"limit": 50}, headers=anna)
    by_event = await client.get(OUTINGS, params={"event_id": event_id}, headers=anna)
    mine = await client.get(OUTINGS, params={"mine": "true"}, headers=biel)

    ids = [outing["id"] for outing in everything.json()["outings"]]
    assert ids.index(of_biel["id"]) < ids.index(linked["id"])
    assert [outing["id"] for outing in by_event.json()["outings"]] == [linked["id"]]
    assert [outing["id"] for outing in mine.json()["outings"]] == [of_biel["id"]]


async def test_list_is_paginated_by_a_keyset_cursor(client: AsyncClient) -> None:
    # TG-644: limit + cursor, next_cursor null a l'ultima pagina
    headers = await login_headers(client)
    start = datetime.now(UTC) + timedelta(days=500)
    created = [
        await _create(
            client,
            headers,
            starts_at=_iso(start + timedelta(hours=hour)),
            ends_at=_iso(start + timedelta(hours=hour + 1)),
        )
        for hour in range(3)
    ]

    first = await client.get(
        OUTINGS, params={"mine": "true", "limit": 2}, headers=headers
    )
    second = await client.get(
        OUTINGS,
        params={"mine": "true", "limit": 2, "cursor": first.json()["next_cursor"]},
        headers=headers,
    )

    assert first.status_code == 200
    assert [o["id"] for o in first.json()["outings"]] == [c["id"] for c in created[:2]]
    assert isinstance(first.json()["next_cursor"], str)
    assert [o["id"] for o in second.json()["outings"]] == [created[2]["id"]]
    assert second.json()["next_cursor"] is None


@pytest.mark.parametrize("limit", [0, 51])
async def test_list_with_a_limit_out_of_range_is_422(
    client: AsyncClient, limit: int
) -> None:
    # TG-644: limit acotat (1-50)
    headers = await login_headers(client)

    response = await client.get(OUTINGS, params={"limit": limit}, headers=headers)

    assert_problem(response, 422, "VALIDATION_ERROR")


async def test_list_with_an_invalid_cursor_is_422(client: AsyncClient) -> None:
    # TG-644: cursor que l'API no ha emes
    headers = await login_headers(client)

    response = await client.get(OUTINGS, params={"cursor": "nope"}, headers=headers)

    assert_problem(response, 422, "INVALID_CURSOR")


async def test_get_returns_the_detail_with_the_author(client: AsyncClient) -> None:
    # TG-629 criteri 2
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)

    response = await client.get(f"{OUTINGS}/{created['id']}", headers=biel)

    assert response.status_code == 200
    # TG-668: is_participant is relative to who asks (Biel has not joined)
    assert response.json() == {**created, "is_participant": False}


async def test_get_of_an_unknown_outing_is_404(client: AsyncClient) -> None:
    headers = await login_headers(client)

    response = await client.get(f"{OUTINGS}/{uuid.uuid7()}", headers=headers)

    assert_problem(response, 404, OUTING_NOT_FOUND)


async def test_get_with_a_malformed_id_is_422(client: AsyncClient) -> None:
    headers = await login_headers(client)

    response = await client.get(f"{OUTINGS}/not-a-uuid", headers=headers)

    assert response.status_code == 422


# --- update and delete ----------------------------------------------------------


async def test_the_author_can_patch_her_outing(client: AsyncClient) -> None:
    # TG-629 criteri 3
    anna = await login_headers(client)
    created = await _create(client, anna)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"title": "Nou títol"}, headers=anna
    )

    assert response.status_code == 200
    assert response.json()["title"] == "Nou títol"
    assert response.json()["description"] == created["description"]


async def test_patch_with_a_null_title_is_422(client: AsyncClient) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"title": None}, headers=anna
    )

    assert response.status_code == 422


async def test_patch_can_unlink_the_event(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna, event_id=await _event_id(connection))

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"event_id": None}, headers=anna
    )

    assert response.status_code == 200
    assert response.json()["event_id"] is None


@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
async def test_someone_else_gets_403(client: AsyncClient, method: str) -> None:
    # TG-629 criteri 3: 403 si no és l'autora
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)

    response = await client.request(
        method, f"{OUTINGS}/{created['id']}", json={"title": "Meva"}, headers=biel
    )

    assert_problem(response, 403, OUTING_FORBIDDEN)
    still = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert still.json()["title"] == created["title"]


@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
async def test_unknown_outing_gets_404(client: AsyncClient, method: str) -> None:
    # TG-629 criteri 3: 404 si no existeix
    headers = await login_headers(client)

    response = await client.request(
        method, f"{OUTINGS}/{uuid.uuid7()}", json={"title": "Nou"}, headers=headers
    )

    assert_problem(response, 404, OUTING_NOT_FOUND)


async def test_the_author_can_delete_her_outing(client: AsyncClient) -> None:
    # TG-629 criteri 3
    anna = await login_headers(client)
    created = await _create(client, anna)

    response = await client.delete(f"{OUTINGS}/{created['id']}", headers=anna)

    assert response.status_code == 204
    gone = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert_problem(gone, 404, OUTING_NOT_FOUND)


# --- events ---------------------------------------------------------------------


async def test_outings_do_not_appear_in_the_events_endpoints(
    client: AsyncClient,
) -> None:
    # TG-629 criteri 5: el contracte amb Spotwise (TG-351) no canvia
    headers = await login_headers(client)
    created = await _create(client, headers)

    active = await client.get("/api/events/active")
    upcoming = await client.get("/api/events/upcoming", params={"days": 30})

    listed = [event["id"] for event in active.json() + upcoming.json()]
    assert created["id"] not in listed
    assert all(event["title"] != created["title"] for event in upcoming.json())


# --- place (TG-661) -------------------------------------------------------------

LIBRARY = {
    "name": "Biblioteca Sant Pau - Santa Creu",
    "address": "Carrer del Carme, 47",
}
SAN_ANTONIO = {"latitude": 41.3826, "longitude": 2.166}


async def test_create_without_a_place_answers_a_null_place(
    client: AsyncClient,
) -> None:
    headers = await login_headers(client)

    created = await _create(client, headers)

    assert created["place"] is None


async def test_create_keeps_the_place_and_get_returns_it(client: AsyncClient) -> None:
    headers = await login_headers(client)

    created = await _create(client, headers, place=LIBRARY)
    fetched = await client.get(f"{OUTINGS}/{created['id']}", headers=headers)

    assert created["place"] == LIBRARY
    assert fetched.json()["place"] == LIBRARY


async def test_the_list_shows_the_place(client: AsyncClient) -> None:
    headers = await login_headers(client)
    created = await _create(client, headers, place=LIBRARY)

    response = await client.get(OUTINGS, params={"mine": "true"}, headers=headers)

    shown = [item for item in response.json()["outings"] if item["id"] == created["id"]]
    assert [item["place"] for item in shown] == [LIBRARY]


async def test_create_with_an_address_left_out_stores_an_empty_one(
    client: AsyncClient,
) -> None:
    headers = await login_headers(client)

    created = await _create(client, headers, place={"name": "Espai d'estudi"})

    assert created["place"] == {"name": "Espai d'estudi", "address": ""}


@pytest.mark.parametrize(
    "place",
    [
        {"name": "   ", "address": "Carrer del Carme, 47"},
        {"name": "n" * 121, "address": ""},
        {"name": "Biblioteca", "address": "a" * 201},
    ],
    ids=["no-name", "name-too-long", "address-too-long"],
)
async def test_create_with_an_invalid_place_is_422(
    client: AsyncClient, place: dict[str, str]
) -> None:
    headers = await login_headers(client)

    response = await client.post(OUTINGS, json=body(place=place), headers=headers)

    assert_problem(response, 422, OUTING_PLACE_INVALID)


async def test_patch_sets_the_place(client: AsyncClient) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}",
        json={"location": SAN_ANTONIO, "place": LIBRARY},
        headers=anna,
    )

    assert response.status_code == 200
    assert response.json()["place"] == LIBRARY
    assert response.json()["location"] == SAN_ANTONIO


async def test_patch_with_a_null_place_clears_it(client: AsyncClient) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna, place=LIBRARY)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"place": None}, headers=anna
    )

    assert response.status_code == 200
    assert response.json()["place"] is None


async def test_patch_of_other_fields_keeps_the_place(client: AsyncClient) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna, place=LIBRARY)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"title": "Nou títol"}, headers=anna
    )

    assert response.json()["place"] == LIBRARY


async def test_patch_of_the_location_alone_clears_the_place(
    client: AsyncClient,
) -> None:
    # The name would not match the new coordinates any more.
    anna = await login_headers(client)
    created = await _create(client, anna, place=LIBRARY)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"location": SAN_ANTONIO}, headers=anna
    )
    fetched = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)

    assert response.json()["place"] is None
    assert fetched.json()["place"] is None


# --- TG-668 (PR 3): participants ------------------------------------------------

OUTING_AUTHOR_CANNOT_LEAVE = "OUTING_AUTHOR_CANNOT_LEAVE"


def _participation(outing: dict[str, Any]) -> str:
    return f"{OUTINGS}/{outing['id']}/participation"


async def test_create_makes_the_author_a_participant(client: AsyncClient) -> None:
    anna = await login_headers(client, "Anna")

    created = await _create(client, anna)

    assert created["is_participant"] is True
    assert (await client.get(f"{OUTINGS}/{created['id']}", headers=anna)).json()[
        "is_participant"
    ] is True


async def test_join_is_201_then_200_and_the_outing_shows_it(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)

    first = await client.put(_participation(created), headers=biel)
    again = await client.put(_participation(created), headers=biel)

    assert first.status_code == 201
    assert again.status_code == 200
    assert first.content == b"" and again.content == b""
    seen = await client.get(f"{OUTINGS}/{created['id']}", headers=biel)
    assert seen.json()["is_participant"] is True


async def test_is_participant_depends_on_who_asks_in_the_list(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)
    await client.put(_participation(created), headers=biel)
    other = await login_headers(client, "Cesc")

    def flag(listed: Response) -> bool:
        listing: list[dict[str, Any]] = listed.json()["outings"]
        mine = next(o for o in listing if o["id"] == created["id"])
        return bool(mine["is_participant"])

    assert flag(await client.get(OUTINGS, headers=biel)) is True
    assert flag(await client.get(OUTINGS, headers=anna)) is True
    assert flag(await client.get(OUTINGS, headers=other)) is False


async def test_patch_response_carries_is_participant(client: AsyncClient) -> None:
    anna = await login_headers(client, "Anna")
    created = await _create(client, anna)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}", json={"title": "Nou títol"}, headers=anna
    )

    assert response.status_code == 200
    assert response.json()["is_participant"] is True


async def test_leave_is_204_and_idempotent(client: AsyncClient) -> None:
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)
    await client.put(_participation(created), headers=biel)

    first = await client.delete(_participation(created), headers=biel)
    again = await client.delete(_participation(created), headers=biel)

    assert first.status_code == 204
    assert again.status_code == 204
    seen = await client.get(f"{OUTINGS}/{created['id']}", headers=biel)
    assert seen.json()["is_participant"] is False


async def test_the_author_cannot_leave_her_own_outing(client: AsyncClient) -> None:
    anna = await login_headers(client, "Anna")
    created = await _create(client, anna)

    response = await client.delete(_participation(created), headers=anna)

    assert_problem(response, 409, OUTING_AUTHOR_CANNOT_LEAVE)
    seen = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert seen.json()["is_participant"] is True


async def test_the_author_joining_again_is_200(client: AsyncClient) -> None:
    anna = await login_headers(client, "Anna")
    created = await _create(client, anna)

    response = await client.put(_participation(created), headers=anna)

    assert response.status_code == 200


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
async def test_participation_of_an_unknown_outing_is_404(
    client: AsyncClient, method: str
) -> None:
    headers = await login_headers(client)

    response = await client.request(
        method, f"{OUTINGS}/{uuid.uuid7()}/participation", headers=headers
    )

    assert_problem(response, 404, OUTING_NOT_FOUND)


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
async def test_participation_with_a_malformed_id_is_422(
    client: AsyncClient, method: str
) -> None:
    headers = await login_headers(client)

    response = await client.request(
        method, f"{OUTINGS}/not-a-uuid/participation", headers=headers
    )

    assert response.status_code == 422


async def test_deleting_the_outing_removes_its_participants(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)
    await client.put(_participation(created), headers=biel)

    deleted = await client.delete(f"{OUTINGS}/{created['id']}", headers=anna)

    assert deleted.status_code == 204
    left = await connection.execute(
        text("SELECT count(*) FROM outing_participants WHERE outing_id = :id"),
        {"id": uuid.UUID(created["id"])},
    )
    assert left.scalar_one() == 0


# --- last-write-wins and client_id (TG-66, tasca 787) ---------------------------


def _assert_stale(response: Response) -> Any:
    assert_problem(response, 409, "STALE_WRITE")
    problem = response.json()
    assert {"type", "title", "status", "detail", "code"} <= set(problem)
    assert problem["status"] == 409
    return problem["current"]


def _before(stamp: str, minutes: int = 1) -> str:
    return _iso(datetime.fromisoformat(stamp) - timedelta(minutes=minutes))


async def test_tg66_patch_with_a_newer_client_time_keeps_it(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)
    client_time = datetime.now(UTC)

    response = await client.patch(
        f"{OUTINGS}/{created['id']}",
        json={"title": "Editat sense connexió", "client_updated_at": _iso(client_time)},
        headers=anna,
    )

    assert response.status_code == 200, response.text
    assert response.json()["title"] == "Editat sense connexió"
    assert datetime.fromisoformat(response.json()["updated_at"]) == client_time


async def test_tg66_patch_with_an_older_client_time_is_409_with_the_current_outing(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)

    stale = await client.patch(
        f"{OUTINGS}/{created['id']}",
        json={"title": "Antic", "client_updated_at": _before(created["updated_at"])},
        headers=anna,
    )

    current = _assert_stale(stale)
    shown = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert current == shown.json()
    assert shown.json()["title"] == created["title"]


async def test_tg66_delete_with_an_older_client_time_is_409_with_the_current_outing(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)

    stale = await client.delete(
        f"{OUTINGS}/{created['id']}",
        params={"client_updated_at": _before(created["updated_at"])},
        headers=anna,
    )

    current = _assert_stale(stale)
    shown = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert shown.status_code == 200
    assert current == shown.json()


async def test_tg66_delete_with_a_newer_client_time_is_204(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)

    response = await client.delete(
        f"{OUTINGS}/{created['id']}",
        params={"client_updated_at": _iso(datetime.now(UTC))},
        headers=anna,
    )

    assert response.status_code == 204
    gone = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert_problem(gone, 404, OUTING_NOT_FOUND)


async def test_tg66_delete_with_a_client_time_without_zone_is_422(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client)
    created = await _create(client, anna)

    response = await client.delete(
        f"{OUTINGS}/{created['id']}",
        params={"client_updated_at": "2026-12-04T12:00:00"},
        headers=anna,
    )

    assert_problem(response, 422, "VALIDATION_ERROR")
    still = await client.get(f"{OUTINGS}/{created['id']}", headers=anna)
    assert still.status_code == 200


@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
async def test_tg66_someone_else_gets_403_before_last_write_wins(
    client: AsyncClient, method: str
) -> None:
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    created = await _create(client, anna)
    old = _before(created["updated_at"], minutes=60)

    response = await client.request(
        method,
        f"{OUTINGS}/{created['id']}",
        json={"title": "Meva", "client_updated_at": old} if method == "PATCH" else None,
        params={"client_updated_at": old} if method == "DELETE" else None,
        headers=biel,
    )

    assert_problem(response, 403, OUTING_FORBIDDEN)


async def test_tg66_a_repeated_post_with_the_same_client_id_is_201_with_one_outing(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client)
    client_id = str(uuid.uuid4())

    first = await client.post(OUTINGS, json=body(client_id=client_id), headers=anna)
    second = await client.post(OUTINGS, json=body(client_id=client_id), headers=anna)

    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text
    assert second.json()["id"] == first.json()["id"]
    assert "client_id" not in second.json()
    stored = await connection.execute(
        text("SELECT count(*) FROM outings WHERE client_id = :client_id"),
        {"client_id": uuid.UUID(client_id)},
    )
    assert stored.scalar_one() == 1
    participants = await connection.execute(
        text("SELECT count(*) FROM outing_participants WHERE outing_id = :id"),
        {"id": uuid.UUID(first.json()["id"])},
    )
    assert participants.scalar_one() == 1


async def test_tg66_the_same_client_id_of_two_authors_makes_two_outings(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client, "Anna")
    biel = await login_headers(client, "Biel")
    client_id = str(uuid.uuid4())

    mine = await client.post(OUTINGS, json=body(client_id=client_id), headers=anna)
    theirs = await client.post(OUTINGS, json=body(client_id=client_id), headers=biel)

    assert mine.status_code == theirs.status_code == 201
    assert mine.json()["id"] != theirs.json()["id"]
