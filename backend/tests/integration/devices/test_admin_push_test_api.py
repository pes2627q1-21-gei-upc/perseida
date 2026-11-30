"""``POST /api/admin/devices/push-test`` with PostgreSQL and Redis for real
(TG-73, criteris 7 i 12). FCM is ``FakePushSender``.

Contract: body ``{"user_id": uuid, "title": str (1..100), "body": str (1..500)}``,
admin only -> 200 ``{"sent": int}``; 503 ``PUSH_UNAVAILABLE`` if the provider is down.
"""

import os
import uuid

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.application.auth.errors import INVALID_SESSION
from app.application.shared.error_codes import INSUFFICIENT_ROLE, PUSH_UNAVAILABLE
from app.domain.devices.models import PushResult
from tests.fakes.devices import FakePushSender
from tests.integration.devices.support import (
    Account,
    assert_problem,
    login,
    make_admin,
    new_token,
    rows_of_token,
    user_id_of,
)

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

PUSH_TEST = "/api/admin/devices/push-test"


async def register(client: AsyncClient, account: Account, device_token: str) -> None:
    response = await client.post(
        "/api/devices",
        json={"token": device_token, "platform": "android"},
        headers=account.headers,
    )
    assert response.status_code == 200, response.text


async def admin(client: AsyncClient, connection: AsyncConnection) -> Account:
    account = await login(client)
    await make_admin(connection, account)
    return account


def body_for(user_id: uuid.UUID, /, **changes: object) -> dict[str, object]:
    return {"user_id": str(user_id), "title": "Hola", "body": "Prova"} | changes


async def test_an_admin_sends_to_every_device_of_the_user(
    client: AsyncClient,
    connection: AsyncConnection,
    sender: FakePushSender,
) -> None:
    # TG-73 criteri 12
    boss = await admin(client, connection)
    target = await login(client)
    tokens = [new_token(), new_token()]
    for device_token in tokens:
        await register(client, target, device_token)

    response = await client.post(
        PUSH_TEST,
        json=body_for(await user_id_of(connection, target)),
        headers=boss.headers,
    )

    assert response.status_code == 200
    assert response.json() == {"sent": 2}
    assert len(sender.calls) == 1
    sent_to, notification = sender.calls[0]
    assert sorted(sent_to) == sorted(tokens)
    assert (notification.title, notification.body) == ("Hola", "Prova")


async def test_a_user_without_devices_gets_sent_zero(
    client: AsyncClient,
    connection: AsyncConnection,
    sender: FakePushSender,
) -> None:
    # TG-73 criteri 12
    boss = await admin(client, connection)
    target = await login(client)

    response = await client.post(
        PUSH_TEST,
        json=body_for(await user_id_of(connection, target)),
        headers=boss.headers,
    )

    assert response.status_code == 200
    assert response.json() == {"sent": 0}
    assert sender.calls == []


async def test_a_user_that_does_not_exist_gets_sent_zero(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 12: no devices, nothing to leak about accounts
    boss = await admin(client, connection)

    response = await client.post(
        PUSH_TEST, json=body_for(uuid.uuid4()), headers=boss.headers
    )

    assert response.status_code == 200
    assert response.json() == {"sent": 0}


async def test_only_the_successful_sendings_are_counted(
    client: AsyncClient,
    connection: AsyncConnection,
    sender: FakePushSender,
) -> None:
    # TG-73 criteri 12: a temporary failure is not counted, and the token is kept
    boss = await admin(client, connection)
    target = await login(client)
    good, flaky = new_token(), new_token()
    await register(client, target, good)
    await register(client, target, flaky)
    sender.results[flaky] = PushResult.TRANSIENT_ERROR

    response = await client.post(
        PUSH_TEST,
        json=body_for(await user_id_of(connection, target)),
        headers=boss.headers,
    )

    assert response.json() == {"sent": 1}
    assert len(await rows_of_token(connection, flaky)) == 1


async def test_a_token_the_provider_rejects_is_purged(
    client: AsyncClient,
    connection: AsyncConnection,
    sender: FakePushSender,
) -> None:
    # TG-73 criteri 7, at API level
    boss = await admin(client, connection)
    target = await login(client)
    good, dead = new_token(), new_token()
    await register(client, target, good)
    await register(client, target, dead)
    sender.results[dead] = PushResult.INVALID_TOKEN

    response = await client.post(
        PUSH_TEST,
        json=body_for(await user_id_of(connection, target)),
        headers=boss.headers,
    )

    assert response.json() == {"sent": 1}
    assert await rows_of_token(connection, dead) == []
    assert len(await rows_of_token(connection, good)) == 1


async def test_a_plain_user_is_a_403(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 12
    account = await login(client)

    response = await client.post(
        PUSH_TEST,
        json=body_for(await user_id_of(connection, account)),
        headers=account.headers,
    )

    assert_problem(response, 403, INSUFFICIENT_ROLE)


async def test_a_moderator_is_a_403(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 12: admin only (TG-77)
    account = await login(client)
    await connection.execute(
        text("UPDATE users SET role = 'moderator' WHERE email = :email"),
        {"email": account.email},
    )

    response = await client.post(
        PUSH_TEST, json=body_for(uuid.uuid4()), headers=account.headers
    )

    assert_problem(response, 403, INSUFFICIENT_ROLE)


async def test_without_a_session_it_is_a_401(client: AsyncClient) -> None:
    # TG-73 criteri 12
    response = await client.post(PUSH_TEST, json=body_for(uuid.uuid4()))

    assert_problem(response, 401, INVALID_SESSION)


async def test_a_provider_that_is_down_is_a_503(
    client: AsyncClient,
    connection: AsyncConnection,
    sender: FakePushSender,
) -> None:
    # TG-73 criteri 12 i gestio d'errors: PUSH_UNAVAILABLE, never a bare 500
    boss = await admin(client, connection)
    target = await login(client)
    await register(client, target, new_token())
    sender.fail = True

    response = await client.post(
        PUSH_TEST,
        json=body_for(await user_id_of(connection, target)),
        headers=boss.headers,
    )

    assert_problem(response, 503, PUSH_UNAVAILABLE)


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        pytest.param({"title": ""}, "title", id="empty-title"),
        pytest.param({"title": "t" * 101}, "title", id="title-101"),
        pytest.param({"body": ""}, "body", id="empty-body"),
        pytest.param({"body": "b" * 501}, "body", id="body-501"),
        pytest.param({"user_id": "not-a-uuid"}, "user_id", id="bad-user-id"),
    ],
)
async def test_an_invalid_body_is_a_422_per_field(
    client: AsyncClient,
    connection: AsyncConnection,
    changes: dict[str, object],
    field: str,
) -> None:
    # TG-73 criteri 12: title <= 100, body <= 500
    boss = await admin(client, connection)

    response = await client.post(
        PUSH_TEST, json=body_for(uuid.uuid4(), **changes), headers=boss.headers
    )

    assert response.status_code == 422
    payload = response.json()
    assert payload["code"] == "VALIDATION_ERROR"
    assert field in {error["field"] for error in payload["errors"]}


async def test_the_limits_are_inclusive(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-73 criteri 12: 100 and 500 characters are valid
    boss = await admin(client, connection)

    response = await client.post(
        PUSH_TEST,
        json=body_for(uuid.uuid4(), title="t" * 100, body="b" * 500),
        headers=boss.headers,
    )

    assert response.status_code == 200


async def test_a_missing_field_is_a_422(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    boss = await admin(client, connection)

    response = await client.post(PUSH_TEST, json={}, headers=boss.headers)

    assert response.status_code == 422
    fields = {e["field"] for e in response.json()["errors"]}
    assert fields == {"user_id", "title", "body"}


def test_the_openapi_exposes_the_push_test_operation(app: FastAPI) -> None:
    # TG-73 (contract)
    operation = app.openapi()["paths"]["/api/admin/devices/push-test"]["post"]

    assert operation["operationId"] == "push_test_device"
