"""Helpers of the push-device API tests (TG-73)."""

import uuid
from typing import Any

from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from tests.factories.google import token

PROBLEM_JSON = "application/problem+json"
SECRET = "i" * 40


class Account:
    def __init__(self, headers: dict[str, str], email: str, tokens: dict[str, Any]):
        self.headers = headers
        self.email = email
        self.tokens = tokens


async def login(client: AsyncClient) -> Account:
    """Create an account through the real login."""
    sub = f"it-{uuid.uuid4().hex}"
    email = f"{sub}@example.test"
    response = await client.post(
        "/api/auth/google",
        json={"id_token": token(sub=sub, email=email, name="Ana")},
    )
    tokens: dict[str, Any] = response.json()
    return Account({"Authorization": f"Bearer {tokens['access_token']}"}, email, tokens)


async def user_id_of(connection: AsyncConnection, account: Account) -> uuid.UUID:
    row = await connection.execute(
        text("SELECT id FROM users WHERE email = :email"), {"email": account.email}
    )
    value: uuid.UUID = row.scalar_one()
    return value


async def make_admin(connection: AsyncConnection, account: Account) -> None:
    await connection.execute(
        text("UPDATE users SET role = 'admin' WHERE email = :email"),
        {"email": account.email},
    )


async def rows_of_token(
    connection: AsyncConnection, device_token: str
) -> list[dict[str, Any]]:
    result = await connection.execute(
        text(
            "SELECT id, user_id, platform, updated_at FROM device_registrations"
            " WHERE token = :token"
        ),
        {"token": device_token},
    )
    return [dict(row) for row in result.mappings()]


def new_token() -> str:
    return f"fcm-{uuid.uuid4().hex}-{uuid.uuid4().hex}"


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code
