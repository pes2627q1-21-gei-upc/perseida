"""Push devices API with PostgreSQL and Redis for real (TG-73, criteris 1-6).

Contract (provisional per la US, definitive d'aquesta implementacio):
- ``POST /api/devices`` ``{"token", "platform": "android"|"ios"}`` + Bearer
  -> 200 ``{"id", "platform"}``.
- ``POST /api/devices/unregister`` ``{"token"}`` + Bearer -> 204, idempotent.
"""

import logging
import os
import uuid

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncConnection

from app.application.auth.errors import INVALID_SESSION
from tests.integration.devices.support import (
    PROBLEM_JSON,
    Account,
    assert_problem,
    login,
    new_token,
    rows_of_token,
    user_id_of,
)

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

REGISTER = "/api/devices"
UNREGISTER = "/api/devices/unregister"


async def register(
    client: AsyncClient, account: Account, device_token: str, platform: str = "android"
) -> dict[str, str]:
    response = await client.post(
        REGISTER,
        json={"token": device_token, "platform": platform},
        headers=account.headers,
    )
    assert response.status_code == 200, response.text
    body: dict[str, str] = response.json()
    return body


async def test_registering_a_token_returns_its_id_and_platform(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 1
    account = await login(client)
    device_token = new_token()

    body = await register(client, account, device_token, "ios")

    rows = await rows_of_token(connection, device_token)
    assert len(rows) == 1
    assert set(body) == {"id", "platform"}
    assert body["platform"] == "ios"
    assert uuid.UUID(body["id"]) == rows[0]["id"]
    assert rows[0]["user_id"] == await user_id_of(connection, account)


async def test_repeating_the_registration_keeps_one_row_and_the_same_id(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 2
    account = await login(client)
    device_token = new_token()
    first = await register(client, account, device_token)
    row_before = (await rows_of_token(connection, device_token))[0]

    second = await register(client, account, device_token)

    rows = await rows_of_token(connection, device_token)
    assert second["id"] == first["id"]
    assert len(rows) == 1
    # Never renewed backwards (the test's transaction shares one ``now()``).
    assert rows[0]["updated_at"] >= row_before["updated_at"]


async def test_another_user_registering_the_token_takes_it_over(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 3: one row, now B's; A stops receiving pushes
    ana = await login(client)
    berta = await login(client)
    device_token = new_token()
    await register(client, ana, device_token)

    await register(client, berta, device_token)

    rows = await rows_of_token(connection, device_token)
    assert [r["user_id"] for r in rows] == [await user_id_of(connection, berta)]


async def test_the_registered_token_is_stored_trimmed(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 1: the registry stores the clean form
    account = await login(client)
    device_token = new_token()

    await register(client, account, f"  {device_token}  ")

    assert len(await rows_of_token(connection, device_token)) == 1


async def test_unregistering_removes_the_token_of_the_user(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 4
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)

    response = await client.post(
        UNREGISTER, json={"token": device_token}, headers=account.headers
    )

    assert response.status_code == 204
    assert response.content == b""
    assert await rows_of_token(connection, device_token) == []


async def test_unregistering_twice_is_still_a_204(client: AsyncClient) -> None:
    # TG-73 criteri 4: idempotent
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)
    body = {"token": device_token}
    await client.post(UNREGISTER, json=body, headers=account.headers)

    response = await client.post(UNREGISTER, json=body, headers=account.headers)

    assert response.status_code == 204


async def test_unregistering_an_unknown_token_is_a_204(client: AsyncClient) -> None:
    # TG-73 criteri 4
    account = await login(client)

    response = await client.post(
        UNREGISTER, json={"token": new_token()}, headers=account.headers
    )

    assert response.status_code == 204


async def test_unregistering_the_token_of_another_user_deletes_nothing(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 4: a 204 that does not leak whether the token exists
    ana = await login(client)
    berta = await login(client)
    device_token = new_token()
    await register(client, ana, device_token)

    response = await client.post(
        UNREGISTER, json={"token": device_token}, headers=berta.headers
    )

    assert response.status_code == 204
    rows = await rows_of_token(connection, device_token)
    assert [r["user_id"] for r in rows] == [await user_id_of(connection, ana)]


@pytest.mark.parametrize("path", [REGISTER, UNREGISTER])
async def test_without_a_session_it_is_a_401(client: AsyncClient, path: str) -> None:
    # TG-73 criteri 6
    response = await client.post(
        path, json={"token": new_token(), "platform": "android"}
    )

    assert_problem(response, 401, INVALID_SESSION)


@pytest.mark.parametrize("path", [REGISTER, UNREGISTER])
async def test_an_invalid_bearer_is_a_401(client: AsyncClient, path: str) -> None:
    # TG-73 criteri 6
    response = await client.post(
        path,
        json={"token": new_token(), "platform": "android"},
        headers={"Authorization": "Bearer not-a-jwt"},
    )

    assert_problem(response, 401, INVALID_SESSION)


async def test_a_revoked_session_is_a_401(client: AsyncClient) -> None:
    # TG-73 criteri 6
    account = await login(client)
    await client.post("/api/auth/logout", headers=account.headers)

    response = await client.post(
        REGISTER,
        json={"token": new_token(), "platform": "android"},
        headers=account.headers,
    )

    assert_problem(response, 401, INVALID_SESSION)


def _assert_validation(payload: dict[str, object], field: str) -> None:
    assert payload["code"] == "VALIDATION_ERROR"
    errors = payload["errors"]
    assert isinstance(errors, list)
    assert field in {error["field"] for error in errors}


@pytest.mark.parametrize(
    ("body", "field"),
    [
        pytest.param({"token": "", "platform": "android"}, "token", id="empty-token"),
        pytest.param({"token": "x" * 4097, "platform": "ios"}, "token", id="too-long"),
        pytest.param({"platform": "android"}, "token", id="missing-token"),
        pytest.param({"token": "abc"}, "platform", id="missing-platform"),
        pytest.param({"token": "abc", "platform": "windows"}, "platform", id="unknown"),
    ],
)
async def test_an_invalid_register_body_is_a_422_per_field(
    client: AsyncClient, body: dict[str, str], field: str
) -> None:
    # TG-73 criteri 6
    account = await login(client)

    response = await client.post(REGISTER, json=body, headers=account.headers)

    assert response.status_code == 422
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    _assert_validation(response.json(), field)


@pytest.mark.parametrize(
    "body",
    [
        pytest.param({"token": ""}, id="empty"),
        pytest.param({"token": "x" * 4097}, id="too-long"),
        pytest.param({}, id="missing"),
    ],
)
async def test_an_invalid_unregister_body_is_a_422(
    client: AsyncClient, body: dict[str, str]
) -> None:
    # TG-73 criteri 6
    account = await login(client)

    response = await client.post(UNREGISTER, json=body, headers=account.headers)

    assert response.status_code == 422
    _assert_validation(response.json(), "token")


async def test_a_token_of_exactly_4096_characters_is_accepted(
    client: AsyncClient,
) -> None:
    # TG-73 criteri 6: the limit is inclusive
    account = await login(client)

    await register(client, account, "x" * 4096)


async def test_the_whole_token_never_reaches_the_logs(
    client: AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    # TG-73 criteri 6: only the last 6 characters may be logged
    caplog.set_level(logging.DEBUG)
    account = await login(client)
    device_token = new_token()

    await register(client, account, device_token)
    await client.post(UNREGISTER, json={"token": device_token}, headers=account.headers)
    # An invalid body goes through the validation handler: no token either.
    await client.post(
        REGISTER, json={"token": device_token, "platform": "x"}, headers=account.headers
    )

    assert device_token not in caplog.text


def test_the_openapi_exposes_the_device_operations(app: FastAPI) -> None:
    # TG-73 (contract): operation ids fixed for the generated frontend client
    schema = app.openapi()

    assert schema["paths"]["/api/devices"]["post"]["operationId"] == "register_device"
    unregister = schema["paths"]["/api/devices/unregister"]["post"]
    assert unregister["operationId"] == "unregister_device"
    assert "204" in unregister["responses"]
