"""Logout that also unregisters the push device (TG-73, criteri 5).

PostgreSQL and Redis for real. ``POST /api/auth/logout`` accepts an optional body
``{"device_token": str | None}``: the token is removed only if it belongs to the
user of the session. The answer is always 204 and the session is always revoked, even
if the removal fails or the token is unusable (empty, too long).
Existing logout tests (no body) live in test_auth_api.py.
"""

import logging
import os
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.application.auth.errors import INVALID_SESSION
from app.application.devices.device_service import DeviceService
from app.domain.auth.models import SessionClaims
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from tests.fakes.devices import InMemoryDeviceRegistry
from tests.integration.devices.support import (
    SECRET,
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

LOGOUT = "/api/auth/logout"


async def register(client: AsyncClient, account: Account, device_token: str) -> None:
    response = await client.post(
        "/api/devices",
        json={"token": device_token, "platform": "android"},
        headers=account.headers,
    )
    assert response.status_code == 200, response.text


async def assert_session_is_revoked(client: AsyncClient, account: Account) -> None:
    # A route that needs a live session
    response = await client.post(
        "/api/devices/unregister",
        json={"token": new_token()},
        headers=account.headers,
    )
    assert_problem(response, 401, INVALID_SESSION)


async def test_logout_with_the_device_token_removes_it_and_closes_the_session(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 5
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)

    response = await client.post(
        LOGOUT, json={"device_token": device_token}, headers=account.headers
    )

    assert response.status_code == 204
    assert await rows_of_token(connection, device_token) == []
    await assert_session_is_revoked(client, account)


async def test_logout_without_a_body_keeps_the_devices(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 5: the current behaviour is intact
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)

    response = await client.post(LOGOUT, headers=account.headers)

    assert response.status_code == 204
    assert len(await rows_of_token(connection, device_token)) == 1
    await assert_session_is_revoked(client, account)


async def test_logout_with_a_null_device_token_is_the_plain_logout(
    client: AsyncClient,
) -> None:
    # TG-73 criteri 5: the field is optional
    account = await login(client)

    response = await client.post(
        LOGOUT, json={"device_token": None}, headers=account.headers
    )

    assert response.status_code == 204
    await assert_session_is_revoked(client, account)


async def test_logout_does_not_remove_the_device_token_of_another_user(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 5: only a token of the session's user is removed
    ana = await login(client)
    berta = await login(client)
    device_token = new_token()
    await register(client, ana, device_token)

    response = await client.post(
        LOGOUT, json={"device_token": device_token}, headers=berta.headers
    )

    assert response.status_code == 204
    rows = await rows_of_token(connection, device_token)
    assert [r["user_id"] for r in rows] == [await user_id_of(connection, ana)]
    await assert_session_is_revoked(client, berta)


async def test_logout_of_a_suspended_account_still_removes_the_device(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 5: the removal goes by google_sub, not by the account status
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)
    await connection.execute(
        text("UPDATE users SET status = 'suspended' WHERE email = :email"),
        {"email": account.email},
    )

    response = await client.post(
        LOGOUT, json={"device_token": device_token}, headers=account.headers
    )

    assert response.status_code == 204
    assert await rows_of_token(connection, device_token) == []


async def test_logout_with_an_unknown_device_token_is_a_204(
    client: AsyncClient,
) -> None:
    # TG-73 criteri 5
    account = await login(client)

    response = await client.post(
        LOGOUT, json={"device_token": new_token()}, headers=account.headers
    )

    assert response.status_code == 204
    await assert_session_is_revoked(client, account)


@pytest.mark.parametrize(
    "device_token",
    [
        pytest.param(123, id="number"),
        pytest.param(["tok"], id="list"),
        pytest.param({"a": 1}, id="object"),
        pytest.param(True, id="boolean"),
    ],
)
async def test_logout_with_a_device_token_of_the_wrong_type_is_the_plain_logout(
    client: AsyncClient, device_token: object
) -> None:
    # TG-73 criteri 5: a non-string token is as if there were none (204, no 422)
    account = await login(client)

    response = await client.post(
        LOGOUT, json={"device_token": device_token}, headers=account.headers
    )

    assert response.status_code == 204
    await assert_session_is_revoked(client, account)


async def test_a_failing_removal_does_not_break_the_logout(
    app: FastAPI,
    client: AsyncClient,
    connection: AsyncConnection,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-73 criteri 5: best effort; never a 5xx, and the token stays out of the logs
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)
    broken = InMemoryDeviceRegistry()
    broken.fail = True
    app.state.device_service = DeviceService(broken)
    caplog.set_level(logging.DEBUG)

    response = await client.post(
        LOGOUT, json={"device_token": device_token}, headers=account.headers
    )

    assert response.status_code == 204
    assert len(await rows_of_token(connection, device_token)) == 1
    assert device_token not in caplog.text
    await assert_session_is_revoked(client, account)


async def test_logout_with_an_expired_but_signed_access_token_removes_the_device(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 5. Decision: AuthService.logout already closes the session with
    # an expired access token (signature only), so the same trust identifies the
    # user and the removal is done too.
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)
    codec = JwtTokenCodec(SECRET)
    live = codec.decode(account.tokens["access_token"])
    expired = codec.encode(
        SessionClaims(
            sub=live.sub,
            jti=live.jti,
            sid=live.sid,
            type=live.type,
            exp=datetime.now(UTC) - timedelta(minutes=5),
        )
    )

    response = await client.post(
        LOGOUT,
        json={"device_token": device_token},
        headers={"Authorization": f"Bearer {expired}"},
    )

    assert response.status_code == 204
    assert await rows_of_token(connection, device_token) == []


@pytest.mark.parametrize(
    "headers",
    [
        pytest.param({}, id="no-bearer"),
        pytest.param({"Authorization": "Bearer not-a-jwt"}, id="invalid-bearer"),
    ],
)
async def test_logout_without_a_valid_session_removes_nothing(
    client: AsyncClient, connection: AsyncConnection, headers: dict[str, str]
) -> None:
    # TG-73 criteri 5: no session, no user, so no removal; still a 204
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)

    response = await client.post(
        LOGOUT, json={"device_token": device_token}, headers=headers
    )

    assert response.status_code == 204
    assert len(await rows_of_token(connection, device_token)) == 1


@pytest.mark.parametrize(
    "value",
    [pytest.param("", id="empty"), pytest.param("x" * 4097, id="too-long")],
)
async def test_an_unusable_device_token_in_the_body_is_ignored(
    client: AsyncClient, connection: AsyncConnection, value: str
) -> None:
    # TG-73 criteri 5: a logout cannot fail because of the device token (no 422);
    # the session is revoked and the removal is simply ignored.
    account = await login(client)
    device_token = new_token()
    await register(client, account, device_token)

    response = await client.post(
        LOGOUT, json={"device_token": value}, headers=account.headers
    )

    assert response.status_code == 204
    assert len(await rows_of_token(connection, device_token)) == 1
    await assert_session_is_revoked(client, account)


def test_the_openapi_exposes_the_optional_logout_body(app: FastAPI) -> None:
    # TG-73 (contract): the body is optional, so the old clients keep working
    operation = app.openapi()["paths"]["/api/auth/logout"]["post"]

    assert operation["operationId"] == "logout"
    assert "requestBody" in operation
    assert not operation["requestBody"].get("required", False)
