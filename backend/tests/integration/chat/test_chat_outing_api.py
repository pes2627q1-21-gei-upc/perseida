"""REST API of the chat of an outing, PostgreSQL and Redis for real (TG-668, PR 4).

Same app and fixtures as ``test_chat_api`` (Google simulated, everything else
real, one rolled-back transaction per test). Contract fixed here:

* ``PUT /api/outings/{outing_id}/chat/room`` -> 200 with the room (created if it
  did not exist, idempotent) and ``GET /api/outings/{outing_id}/chat/messages``
  -> 200 with ``{messages, next_cursor}``: the same shapes, pagination, limits
  and errors as the endpoints of an event.
* Only the participants of the outing (the author always is one) may use them:
  someone else gets 403 ``FORBIDDEN`` and no room is created; an unknown outing
  is 404 ``OUTING_NOT_FOUND``; no session is 401 ``INVALID_SESSION``; a malformed
  id is 422.
* ``GET /api/chat/rooms`` lists the rooms of the events the user follows and the
  ones of the outings she takes part in. EVERY entry of the response now has
  ``kind`` (``"event"`` | ``"outing"``) and ``outing_id``; ``event_id`` is
  ``null`` in an outing room and ``outing_id`` is ``null`` in an event room.
  Nothing else changes: ``id``, ``created_at`` and ``last_message`` are as before.
* Leaving the outing (``DELETE /api/outings/{id}/participation``) closes the door.
"""

# Fixtures imported from the sibling module are used as arguments by name.
# ruff: noqa: F811

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.application.auth.errors import INVALID_SESSION
from app.domain.chat.errors import CHAT_INVALID_CURSOR, CHAT_INVALID_LIMIT
from app.domain.outings.errors import OUTING_NOT_FOUND
from tests.integration.chat.test_chat_api import (  # noqa: F401
    ROOMS,
    _preexisting_data_is_kept,
    _schema_at_head,
    app,
    assert_problem,
    client,
    connection,
    factory,
    google_certs,
    ids,
    login_headers,
    seed_event,
    seed_history,
    seed_message,
    seed_room,
    subscribe,
    user_id_of,
)

NOW = datetime(2026, 11, 17, 21, 0, tzinfo=UTC)
OUTINGS = "/api/outings"
ROOM_KEYS = {"id", "kind", "event_id", "outing_id", "created_at", "last_message"}
MESSAGE_KEYS = {
    "id",
    "room_id",
    "author",
    "text",
    "image_url",
    "sent_at",
    "hidden",
    "moderation_status",
}
INSERT_OUTING_ROOM = text(
    "INSERT INTO chat_rooms (id, outing_id, created_at)"
    " VALUES (:id, :outing_id, :created_at)"
)
COUNT_ROOMS_OF_OUTING = text(
    "SELECT count(*) FROM chat_rooms WHERE outing_id = :outing_id"
)


def room_of(outing_id: uuid.UUID | str) -> str:
    return f"{OUTINGS}/{outing_id}/chat/room"


def messages_of(outing_id: uuid.UUID | str) -> str:
    return f"{OUTINGS}/{outing_id}/chat/messages"


async def create_outing(client: AsyncClient, headers: dict[str, str]) -> uuid.UUID:
    """An outing of the user of ``headers`` (who is a participant, as its author)."""
    start = datetime.now(UTC) + timedelta(days=1)
    response = await client.post(
        OUTINGS,
        json={
            "title": "Perseides al Montsec",
            "description": "",
            "starts_at": start.isoformat(),
            "ends_at": (start + timedelta(hours=3)).isoformat(),
            "location": {"latitude": 42.0517, "longitude": 0.7296},
            "event_id": None,
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def join(
    client: AsyncClient, headers: dict[str, str], outing_id: uuid.UUID
) -> None:
    response = await client.put(f"{OUTINGS}/{outing_id}/participation", headers=headers)
    assert response.status_code in (200, 201), response.text


async def seed_outing_room(
    connection: AsyncConnection, outing_id: uuid.UUID, created_at: datetime = NOW
) -> uuid.UUID:
    room_id = uuid.uuid7()
    await connection.execute(
        INSERT_OUTING_ROOM,
        {"id": room_id, "outing_id": outing_id, "created_at": created_at},
    )
    return room_id


async def rooms_count(connection: AsyncConnection, outing_id: uuid.UUID) -> int:
    rows = await connection.execute(COUNT_ROOMS_OF_OUTING, {"outing_id": outing_id})
    return int(rows.scalar_one())


# --- 401 ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [("PUT", "room"), ("GET", "messages")],
    ids=["put-room", "history"],
)
@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer not-a-valid-token"}],
    ids=["no-token", "bad-token"],
)
async def test_tg668_a1_the_chat_of_an_outing_needs_a_session(
    client: AsyncClient, method: str, path: str, headers: dict[str, str]
) -> None:
    outing_id = uuid.uuid7()
    url = room_of(outing_id) if path == "room" else messages_of(outing_id)

    response = await client.request(method, url, headers=headers)

    assert_problem(response, 401, INVALID_SESSION)


# --- PUT room -------------------------------------------------------------------


async def test_tg668_a2_the_author_opens_the_room_of_her_outing(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)

    response = await client.put(room_of(outing_id), headers=headers)

    assert response.status_code == 200
    room = response.json()
    assert set(room) == ROOM_KEYS
    assert room["kind"] == "outing"
    assert room["outing_id"] == str(outing_id)
    assert room["event_id"] is None
    assert room["last_message"] is None
    assert uuid.UUID(room["id"]).version == 7
    assert datetime.fromisoformat(room["created_at"]).tzinfo is not None
    assert await rooms_count(connection, outing_id) == 1


async def test_tg668_a3_put_room_is_idempotent(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)

    first = await client.put(room_of(outing_id), headers=headers)
    second = await client.put(room_of(outing_id), headers=headers)

    assert (first.status_code, second.status_code) == (200, 200)
    assert second.json() == first.json()
    assert await rooms_count(connection, outing_id) == 1


async def test_tg668_a4_put_room_returns_the_existing_room_with_its_last_message(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    me = await user_id_of(client, headers)
    outing_id = await create_outing(client, headers)
    existing = await seed_outing_room(connection, outing_id)
    await seed_message(connection, existing, me, NOW, "antic")
    last = await seed_message(
        connection, existing, me, NOW + timedelta(seconds=5), "nou"
    )

    response = await client.put(room_of(outing_id), headers=headers)

    assert response.status_code == 200
    assert response.json()["id"] == str(existing)
    assert response.json()["last_message"]["id"] == str(last)
    assert set(response.json()["last_message"]) == MESSAGE_KEYS
    assert await rooms_count(connection, outing_id) == 1


async def test_tg668_a5_someone_who_joined_the_outing_can_open_the_room(
    client: AsyncClient,
) -> None:
    anna = await login_headers(client)
    biel = await login_headers(client)
    outing_id = await create_outing(client, anna)
    await join(client, biel, outing_id)

    response = await client.put(room_of(outing_id), headers=biel)

    assert response.status_code == 200
    assert response.json()["outing_id"] == str(outing_id)


async def test_tg668_a6_a_user_who_did_not_join_is_forbidden_and_no_room_is_created(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client)
    biel = await login_headers(client)
    outing_id = await create_outing(client, anna)

    response = await client.put(room_of(outing_id), headers=biel)

    assert_problem(response, 403, "FORBIDDEN")
    assert await rooms_count(connection, outing_id) == 0


@pytest.mark.parametrize("method", ["PUT", "GET"])
async def test_tg668_a7_an_unknown_outing_is_404(
    client: AsyncClient, method: str
) -> None:
    headers = await login_headers(client)
    url = room_of(uuid.uuid7()) if method == "PUT" else messages_of(uuid.uuid7())

    response = await client.request(method, url, headers=headers)

    assert_problem(response, 404, OUTING_NOT_FOUND)


@pytest.mark.parametrize("method", ["PUT", "GET"])
async def test_tg668_a8_a_malformed_outing_id_is_422(
    client: AsyncClient, method: str
) -> None:
    headers = await login_headers(client)
    url = room_of("not-a-uuid") if method == "PUT" else messages_of("not-a-uuid")

    response = await client.request(method, url, headers=headers)

    assert response.status_code == 422


# --- history --------------------------------------------------------------------


async def test_tg668_b1_the_history_is_empty_when_nobody_wrote(
    client: AsyncClient,
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)

    response = await client.get(messages_of(outing_id), headers=headers)

    assert response.status_code == 200
    assert response.json() == {"messages": [], "next_cursor": None}


async def test_tg668_b2_the_history_pages_newest_first_without_gaps(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    me = await user_id_of(client, headers)
    outing_id = await create_outing(client, headers)
    room_id = await seed_outing_room(connection, outing_id)
    expected = await seed_history(connection, room_id, me, 120)

    pages: list[list[str]] = []
    cursor: str | None = None
    while True:
        params: dict[str, Any] = {"limit": 50}
        if cursor is not None:
            params["before"] = cursor
        response = await client.get(
            messages_of(outing_id), params=params, headers=headers
        )
        assert response.status_code == 200
        assert all(set(m) == MESSAGE_KEYS for m in response.json()["messages"])
        pages.append(ids(response.json()["messages"]))
        cursor = response.json()["next_cursor"]
        if cursor is None:
            break

    assert [len(page) for page in pages] == [50, 50, 20]
    assert [i for page in pages for i in page] == [str(i) for i in expected]


async def test_tg668_b3_the_history_of_an_outing_has_no_messages_of_other_rooms(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    me = await user_id_of(client, headers)
    outing_id = await create_outing(client, headers)
    other_outing = await create_outing(client, headers)
    event_id = await seed_event(connection)
    mine = await seed_message(
        connection, await seed_outing_room(connection, outing_id), me, NOW, "meu"
    )
    await seed_message(
        connection, await seed_outing_room(connection, other_outing), me, NOW, "altre"
    )
    await seed_message(connection, await seed_room(connection, event_id), me, NOW, "ev")

    response = await client.get(messages_of(outing_id), headers=headers)

    assert ids(response.json()["messages"]) == [str(mine)]


async def test_tg668_b4_the_history_of_an_outing_creates_its_room_if_missing(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)

    await client.get(messages_of(outing_id), headers=headers)

    assert await rooms_count(connection, outing_id) == 1


async def test_tg668_b5_a_user_who_did_not_join_cannot_read_the_history(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client)
    biel = await login_headers(client)
    outing_id = await create_outing(client, anna)
    room_id = await seed_outing_room(connection, outing_id)
    await seed_message(connection, room_id, await user_id_of(client, anna), NOW)

    response = await client.get(messages_of(outing_id), headers=biel)

    assert_problem(response, 403, "FORBIDDEN")


@pytest.mark.parametrize("limit", [0, 51, -1, 1000])
async def test_tg668_b6_a_limit_out_of_range_is_422(
    client: AsyncClient, limit: int
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)

    response = await client.get(
        messages_of(outing_id), params={"limit": limit}, headers=headers
    )

    assert_problem(response, 422, CHAT_INVALID_LIMIT)


@pytest.mark.parametrize("cursor", ["not-a-cursor!", "bm90LWpzb24", "W10", "x" * 300])
async def test_tg668_b7_an_invalid_cursor_is_422(
    client: AsyncClient, cursor: str
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)

    response = await client.get(
        messages_of(outing_id), params={"before": cursor}, headers=headers
    )

    assert_problem(response, 422, CHAT_INVALID_CURSOR)


# --- leaving and deleting the outing --------------------------------------------


async def test_tg668_c1_after_leaving_the_outing_the_chat_is_closed(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client)
    biel = await login_headers(client)
    outing_id = await create_outing(client, anna)
    await join(client, biel, outing_id)
    assert (await client.put(room_of(outing_id), headers=biel)).status_code == 200

    left = await client.delete(f"{OUTINGS}/{outing_id}/participation", headers=biel)

    assert left.status_code == 204
    assert_problem(await client.put(room_of(outing_id), headers=biel), 403, "FORBIDDEN")
    assert_problem(
        await client.get(messages_of(outing_id), headers=biel), 403, "FORBIDDEN"
    )
    assert (await client.put(room_of(outing_id), headers=anna)).status_code == 200


async def test_tg668_c2_leaving_still_works_when_redis_is_down(
    app: Any, client: AsyncClient
) -> None:
    # The announcement of the lost room is best effort (as when unsubscribing).
    from redis.asyncio import Redis

    anna = await login_headers(client)
    biel = await login_headers(client)
    outing_id = await create_outing(client, anna)
    await join(client, biel, outing_id)
    working = app.state.redis
    # the session store keeps working: only the pub/sub of the outing service is hit
    dead = Redis.from_url(
        "redis://127.0.0.1:1", socket_connect_timeout=0.5, socket_timeout=0.5
    )
    app.state.redis = dead
    try:
        left = await client.delete(f"{OUTINGS}/{outing_id}/participation", headers=biel)
    finally:
        app.state.redis = working
        await dead.aclose()

    assert left.status_code == 204


async def test_tg668_c3_deleting_the_outing_makes_its_chat_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    headers = await login_headers(client)
    outing_id = await create_outing(client, headers)
    await client.put(room_of(outing_id), headers=headers)

    deleted = await client.delete(f"{OUTINGS}/{outing_id}", headers=headers)

    assert deleted.status_code == 204
    assert await rooms_count(connection, outing_id) == 0
    assert_problem(
        await client.get(messages_of(outing_id), headers=headers), 404, OUTING_NOT_FOUND
    )


# --- list of rooms --------------------------------------------------------------


async def test_tg668_d1_the_list_has_event_and_outing_rooms_with_their_kind(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    me = await login_headers(client)
    my_id = await user_id_of(client, me)
    event_id = await seed_event(connection)
    await subscribe(connection, my_id, event_id)
    event_room = await seed_room(connection, event_id, NOW)
    outing_id = await create_outing(client, me)
    outing_room = await seed_outing_room(connection, outing_id, NOW)
    await seed_message(connection, event_room, my_id, NOW + timedelta(minutes=1), "ev")
    outing_last = await seed_message(
        connection, outing_room, my_id, NOW + timedelta(minutes=2), "sortida"
    )

    response = await client.get(ROOMS, headers=me)

    assert response.status_code == 200
    rooms = response.json()
    assert all(set(r) == ROOM_KEYS for r in rooms)
    assert [(r["id"], r["kind"]) for r in rooms] == [
        (str(outing_room), "outing"),
        (str(event_room), "event"),
    ]
    assert rooms[0]["outing_id"] == str(outing_id)
    assert rooms[0]["event_id"] is None
    assert rooms[0]["last_message"]["id"] == str(outing_last)
    assert rooms[1]["event_id"] == str(event_id)
    assert rooms[1]["outing_id"] is None
    assert rooms[1]["last_message"]["text"] == "ev"


async def test_tg668_d2_an_outing_room_is_listed_only_to_participants(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    anna = await login_headers(client)
    biel = await login_headers(client)
    outing_id = await create_outing(client, anna)
    room = await seed_outing_room(connection, outing_id)

    assert (await client.get(ROOMS, headers=biel)).json() == []
    await join(client, biel, outing_id)
    assert [r["id"] for r in (await client.get(ROOMS, headers=biel)).json()] == [
        str(room)
    ]
    await client.delete(f"{OUTINGS}/{outing_id}/participation", headers=biel)
    assert (await client.get(ROOMS, headers=biel)).json() == []
    assert [r["id"] for r in (await client.get(ROOMS, headers=anna)).json()] == [
        str(room)
    ]


async def test_tg668_d3_an_event_room_keeps_its_fields_and_gets_kind_and_null_outing(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # Compatibility: the entries of the events are the old ones plus two fields.
    me = await login_headers(client)
    event_id = await seed_event(connection)
    await subscribe(connection, await user_id_of(client, me), event_id)

    put = await client.put(f"/api/events/{event_id}/chat/room", headers=me)
    listed = await client.get(ROOMS, headers=me)

    for room in (put.json(), listed.json()[0]):
        assert set(room) == ROOM_KEYS
        assert room["kind"] == "event"
        assert room["event_id"] == str(event_id)
        assert room["outing_id"] is None


async def test_tg668_d4_a_user_without_rooms_still_gets_an_empty_array(
    client: AsyncClient,
) -> None:
    headers = await login_headers(client)

    response = await client.get(ROOMS, headers=headers)

    assert response.status_code == 200
    assert response.json() == []
