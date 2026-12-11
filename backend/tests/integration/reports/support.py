"""Helpers of the report tests (TG-80): accounts through the real login and rows of
the reportable contents written with plain SQL, so the tests do not depend on the
repositories of chat, outings and posts.

TG-81 (#711): a message or a post is reported only once it is ``approved`` (until
then nobody else sees it), so the helpers store that state unless told otherwise.
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from httpx import AsyncClient, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from tests.factories.google import token

PROBLEM_JSON = "application/problem+json"
SECRET = "i" * 40
VALIDATION_ERROR = "VALIDATION_ERROR"


class Account:
    """A user created through the real login."""

    def __init__(self, user_id: uuid.UUID, headers: dict[str, str], email: str) -> None:
        self.id = user_id
        self.headers = headers
        self.email = email


async def login(client: AsyncClient, connection: AsyncConnection) -> Account:
    sub = f"it-reports-{uuid.uuid4().hex}"
    email = f"{sub}@example.test"
    response = await client.post(
        "/api/auth/google",
        json={"id_token": token(sub=sub, email=email, name="Ana")},
    )
    tokens: dict[str, Any] = response.json()
    row = await connection.execute(
        text("SELECT id FROM users WHERE email = :email"), {"email": email}
    )
    return Account(
        row.scalar_one(), {"Authorization": f"Bearer {tokens['access_token']}"}, email
    )


async def set_role(connection: AsyncConnection, account: Account, role: str) -> None:
    await connection.execute(
        text("UPDATE users SET role = :role WHERE id = :id"),
        {"role": role, "id": account.id},
    )


async def insert_user(connection: AsyncConnection) -> uuid.UUID:
    """A user that never logs in (the author of a content)."""
    user_id = uuid.uuid7()
    await connection.execute(
        text("INSERT INTO users (id, email) VALUES (:id, :email)"),
        {"id": user_id, "email": f"it-reports-{user_id.hex}@example.test"},
    )
    return user_id


async def insert_event(connection: AsyncConnection) -> uuid.UUID:
    now = datetime.now(UTC)
    result = await connection.execute(
        text(
            "INSERT INTO astronomical_events"
            " (source, external_id, title, summary, category, starts_at, ends_at)"
            " VALUES ('catalog', :external_id, 'Perseides', 'Pluja',"
            " 'meteor_shower', :starts_at, :ends_at) RETURNING id"
        ),
        {
            "external_id": f"it-reports-{uuid.uuid4().hex}",
            "starts_at": now,
            "ends_at": now + timedelta(days=3),
        },
    )
    event_id: uuid.UUID = result.scalar_one()
    return event_id


async def insert_chat_message(
    connection: AsyncConnection,
    author_id: uuid.UUID,
    message: str,
    *,
    readers: Sequence[uuid.UUID] = (),
    status: str = "approved",
) -> uuid.UUID:
    """A message in the room of a new event; ``readers`` are subscribed to it."""
    event_id = await insert_event(connection)
    for reader in readers:
        await connection.execute(
            text(
                "INSERT INTO event_subscriptions (user_id, event_id)"
                " VALUES (:user, :event)"
            ),
            {"user": reader, "event": event_id},
        )
    room = await connection.execute(
        text("INSERT INTO chat_rooms (event_id) VALUES (:event) RETURNING id"),
        {"event": event_id},
    )
    return await _insert_room_message(
        connection, room.scalar_one(), author_id, message, status
    )


async def insert_outing_chat_message(
    connection: AsyncConnection,
    author_id: uuid.UUID,
    message: str,
    *,
    participants: Sequence[uuid.UUID] = (),
    status: str = "approved",
) -> uuid.UUID:
    """A message in the room of a new outing; ``participants`` take part in it."""
    outing_id = await insert_outing(connection, author_id, "Sortida")
    for participant in participants:
        await connection.execute(
            text(
                "INSERT INTO outing_participants (outing_id, user_id)"
                " VALUES (:outing, :user)"
            ),
            {"outing": outing_id, "user": participant},
        )
    room = await connection.execute(
        text("INSERT INTO chat_rooms (outing_id) VALUES (:outing) RETURNING id"),
        {"outing": outing_id},
    )
    return await _insert_room_message(
        connection, room.scalar_one(), author_id, message, status
    )


async def _insert_room_message(
    connection: AsyncConnection,
    room_id: uuid.UUID,
    author_id: uuid.UUID,
    message: str,
    status: str,
) -> uuid.UUID:
    result = await connection.execute(
        text(
            "INSERT INTO chat_messages"
            " (room_id, author_id, text, client_message_id, moderation_status)"
            " VALUES (:room, :author, :text, :client, :status) RETURNING id"
        ),
        {
            "room": room_id,
            "author": author_id,
            "text": message,
            "client": uuid.uuid4(),
            "status": status,
        },
    )
    message_id: uuid.UUID = result.scalar_one()
    return message_id


async def insert_direct_message(
    connection: AsyncConnection,
    sender_id: uuid.UUID,
    recipient_id: uuid.UUID,
    message: str,
    *,
    status: str = "approved",
) -> uuid.UUID:
    user_a, user_b = sorted((sender_id, recipient_id))  # the pair is stored ordered
    conversation = await connection.execute(
        text(
            "INSERT INTO direct_conversations (user_a_id, user_b_id)"
            " VALUES (:a, :b) RETURNING id"
        ),
        {"a": user_a, "b": user_b},
    )
    result = await connection.execute(
        text(
            "INSERT INTO direct_messages"
            " (conversation_id, sender_id, text, client_message_id, moderation_status)"
            " VALUES (:conversation, :sender, :text, :client, :status) RETURNING id"
        ),
        {
            "conversation": conversation.scalar_one(),
            "sender": sender_id,
            "text": message,
            "client": uuid.uuid4(),
            "status": status,
        },
    )
    message_id: uuid.UUID = result.scalar_one()
    return message_id


async def insert_outing(
    connection: AsyncConnection,
    author_id: uuid.UUID,
    title: str,
    description: str = "",
) -> uuid.UUID:
    start = datetime.now(UTC) + timedelta(days=1)
    result = await connection.execute(
        text(
            "INSERT INTO outings (author_id, title, description, starts_at, ends_at,"
            " latitude, longitude) VALUES (:author, :title, :description, :starts,"
            " :ends, 42.0517, 0.7296) RETURNING id"
        ),
        {
            "author": author_id,
            "title": title,
            "description": description,
            "starts": start,
            "ends": start + timedelta(hours=3),
        },
    )
    outing_id: uuid.UUID = result.scalar_one()
    return outing_id


async def insert_post(
    connection: AsyncConnection,
    user_id: uuid.UUID,
    message: str,
    image_path: str | None = None,
    *,
    status: str = "approved",
) -> uuid.UUID:
    event_id = await insert_event(connection)
    result = await connection.execute(
        text(
            "INSERT INTO posts (event_id, user_id, text, image_path, moderation_status)"
            " VALUES (:event, :user, :text, :image, :status) RETURNING id"
        ),
        {
            "event": event_id,
            "user": user_id,
            "text": message,
            "image": image_path,
            "status": status,
        },
    )
    post_id: uuid.UUID = result.scalar_one()
    return post_id


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code
