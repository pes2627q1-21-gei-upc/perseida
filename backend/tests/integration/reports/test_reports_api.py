"""Reports API with PostgreSQL and Redis for real (TG-80, criteris 1 a 7).

Only Google is simulated (respx + a throwaway RSA key); the app, the tables and the
role of every user (read from ``users`` on each request) are the real ones.

Contract: ``POST /api/reports`` (any session) -> 201 ``ReportResponse``;
``GET /api/admin/reports`` and ``PATCH /api/admin/reports/{id}`` for admin and
moderator -> 200; a plain user -> 403 ``INSUFFICIENT_ROLE``.
"""

import os
import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.application.auth.errors import INVALID_SESSION
from app.application.shared.error_codes import INSUFFICIENT_ROLE
from app.domain.reports.errors import (
    ALREADY_REPORTED,
    CANNOT_REPORT_OWN_CONTENT,
    INVALID_CURSOR,
    REPORT_ALREADY_RESOLVED,
    REPORT_DETAILS_TOO_LONG,
    REPORT_NOT_FOUND,
    REPORTED_CONTENT_NOT_FOUND,
)
from tests.integration.reports.support import (
    VALIDATION_ERROR,
    Account,
    assert_problem,
    insert_chat_message,
    insert_direct_message,
    insert_outing,
    insert_outing_chat_message,
    insert_post,
    insert_user,
    login,
    set_role,
)

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

REPORTS = "/api/reports"
QUEUE = "/api/admin/reports"
RESPONSE_FIELDS = {
    "id",
    "reporter_id",
    "content_type",
    "content_id",
    "reason",
    "details",
    "content_excerpt",
    "content_image_url",
    "status",
    "created_at",
}


async def staff(
    client: AsyncClient, connection: AsyncConnection, role: str = "moderator"
) -> Account:
    account = await login(client, connection)
    await set_role(connection, account, role)
    return account


async def report(
    client: AsyncClient,
    account: Account,
    content_type: str,
    content_id: uuid.UUID | str,
    **changes: Any,
) -> Any:
    payload = {
        "content_type": content_type,
        "content_id": str(content_id),
        "reason": "spam",
    } | changes
    response = await client.post(REPORTS, json=payload, headers=account.headers)
    assert response.status_code == 201, response.text
    return response.json()


async def stored(connection: AsyncConnection, report_id: str) -> dict[str, Any]:
    result = await connection.execute(
        text(
            "SELECT reporter_id, content_type, content_id, reason, details,"
            " content_excerpt, status FROM content_reports WHERE id = :id"
        ),
        {"id": uuid.UUID(report_id)},
    )
    return dict(result.mappings().one())


async def a_reported_post(
    client: AsyncClient, connection: AsyncConnection, message: str = "Contingut"
) -> tuple[Account, dict[str, Any]]:
    """A post of someone else, reported by a new account: (reporter, response)."""
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, message)
    return reporter, await report(client, reporter, "post", post_id)


# --- 401: criteri 5 (no session at all) ----------------------------------------------

ANY_ID = "0198a000-0000-7000-8000-000000009001"


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        (
            "POST",
            REPORTS,
            {"content_type": "post", "content_id": ANY_ID, "reason": "spam"},
        ),
        ("GET", QUEUE, None),
        ("PATCH", f"{QUEUE}/{ANY_ID}", {"status": "reviewed"}),
    ],
    ids=["create", "queue", "resolve"],
)
async def test_every_endpoint_requires_a_session(
    client: AsyncClient, method: str, path: str, payload: dict[str, str] | None
) -> None:
    response = await client.request(method, path, json=payload)

    assert_problem(response, 401, INVALID_SESSION)


# --- create: criteris 1 i 4 ----------


async def _content(
    connection: AsyncConnection,
    kind: str,
    author: uuid.UUID,
    other: uuid.UUID,
    status: str = "approved",
) -> tuple[uuid.UUID, str]:
    """A content of ``kind`` written by ``author`` (``other`` is its recipient, and
    a subscriber of the event of a chat message), in the moderation ``status``
    (TG-81; an outing has none)."""
    if kind == "chat_message":
        message_id = await insert_chat_message(
            connection, author, "Mireu!", readers=[other], status=status
        )
        return message_id, "Mireu!"
    if kind == "direct_message":
        message_id = await insert_direct_message(
            connection, author, other, "Ei", status=status
        )
        return message_id, "Ei"
    if kind == "outing":
        return await insert_outing(connection, author, "Sortida"), "Sortida"
    return await insert_post(connection, author, "Foto", status=status), "Foto"


@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "outing", "post"])
async def test_a_user_reports_each_kind_of_content(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    # TG-80 criteris 1 i 4: 201, desada com a pending amb l'excerpt del contingut
    author = await insert_user(connection)
    reporter = await login(client, connection)
    content_id, excerpt = await _content(connection, kind, author, reporter.id)

    response = await client.post(
        REPORTS,
        json={
            "content_type": kind,
            "content_id": str(content_id),
            "reason": "harassment",
            "details": "  M'insulta  ",
        },
        headers=reporter.headers,
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert set(body) == RESPONSE_FIELDS
    assert uuid.UUID(body["id"]).version == 7
    assert body["reporter_id"] == str(reporter.id)
    assert body["content_type"] == kind
    assert body["content_id"] == str(content_id)
    assert body["reason"] == "harassment"
    assert body["details"] == "M'insulta"
    assert body["content_excerpt"] == excerpt
    assert body["status"] == "pending"
    assert body["created_at"]
    row = await stored(connection, body["id"])
    assert row["status"] == "pending"
    assert row["reporter_id"] == reporter.id
    assert row["content_id"] == content_id
    assert row["content_excerpt"] == excerpt


@pytest.mark.parametrize("reason", ["spam", "harassment", "offensive", "other"])
async def test_every_reason_of_the_list_is_accepted(
    client: AsyncClient, connection: AsyncConnection, reason: str
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Contingut")

    body = await report(client, reporter, "post", post_id, reason=reason)

    assert body["reason"] == reason


async def test_the_details_are_optional(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    _, body = await a_reported_post(client, connection)

    assert body["details"] is None


async def test_details_of_500_characters_are_accepted(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Contingut")

    body = await report(client, reporter, "post", post_id, details="d" * 500)

    assert len(body["details"]) == 500


async def test_an_outing_with_a_description_is_reported_with_both_texts(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    outing_id = await insert_outing(connection, author, "Sortida", "Portem termos.")

    body = await report(client, reporter, "outing", outing_id)

    assert body["content_excerpt"] == "Sortida\n\nPortem termos."


async def test_a_long_content_is_reported_with_an_excerpt_cut_at_500(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 4: the excerpt is a snapshot of at most 500 characters
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "y" * 900)

    body = await report(client, reporter, "post", post_id)

    assert body["content_excerpt"] == "y" * 500


async def test_the_excerpt_is_kept_when_the_author_edits_the_content(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 6: the moderator sees what was reported, not what it became
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Text original")
    created = await report(client, reporter, "post", post_id)
    await connection.execute(
        text("UPDATE posts SET text = 'Text editat' WHERE id = :id"), {"id": post_id}
    )
    moderator = await staff(client, connection)

    response = await client.get(QUEUE, headers=moderator.headers)

    item = next(i for i in response.json()["items"] if i["id"] == created["id"])
    assert item["content_excerpt"] == "Text original"


async def test_tg741_a_post_with_an_image_is_reported_with_the_url_of_its_image(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Foto", "posts/abc.jpg")

    created = await report(client, reporter, "post", post_id)

    assert created["content_image_url"] == "/media/posts/abc.jpg"
    moderator = await staff(client, connection)
    response = await client.get(QUEUE, headers=moderator.headers)
    item = next(i for i in response.json()["items"] if i["id"] == created["id"])
    assert item["content_image_url"] == "/media/posts/abc.jpg"


@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "outing", "post"])
async def test_tg741_a_content_without_image_has_a_null_image_url(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    content_id, _ = await _content(connection, kind, author, reporter.id)

    created = await report(client, reporter, kind, content_id)

    assert created["content_image_url"] is None


async def test_tg741_the_image_url_survives_the_removal_of_the_image(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # the report keeps what was reported, like the excerpt
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Foto", "posts/abc.jpg")
    created = await report(client, reporter, "post", post_id)
    await connection.execute(
        text("UPDATE posts SET image_path = NULL WHERE id = :id"), {"id": post_id}
    )
    moderator = await staff(client, connection)

    response = await client.get(QUEUE, headers=moderator.headers)

    item = next(i for i in response.json()["items"] if i["id"] == created["id"])
    assert item["content_image_url"] == "/media/posts/abc.jpg"


async def test_the_excerpt_survives_the_deletion_of_the_content(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # content_id has no foreign key: the report outlives its content
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Text original")
    created = await report(client, reporter, "post", post_id)
    await connection.execute(text("DELETE FROM posts WHERE id = :id"), {"id": post_id})
    moderator = await staff(client, connection)

    response = await client.get(QUEUE, headers=moderator.headers)

    item = next(i for i in response.json()["items"] if i["id"] == created["id"])
    assert item["content_excerpt"] == "Text original"


async def test_a_moderator_can_report_too(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # Any valid session reports, whatever its role.
    author = await insert_user(connection)
    moderator = await staff(client, connection)
    post_id = await insert_post(connection, author, "Contingut")

    body = await report(client, moderator, "post", post_id)

    assert body["reporter_id"] == str(moderator.id)


# --- create errors: criteris 2 i 3 ----------


async def test_tg786_the_sixth_report_in_a_minute_is_rate_limited(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-786: 5 denúncies per usuària cada 60 s; la sisena és 429 amb Retry-After
    # i no es desa.
    author = await insert_user(connection)
    reporter = await login(client, connection)
    for i in range(5):
        await report(
            client, reporter, "post", await insert_post(connection, author, f"P{i}")
        )
    sixth = await insert_post(connection, author, "P5")

    response = await client.post(
        REPORTS,
        json={"content_type": "post", "content_id": str(sixth), "reason": "spam"},
        headers=reporter.headers,
    )

    assert_problem(response, 429, "RATE_LIMITED")
    assert response.headers["Retry-After"] == "60"
    count = await connection.execute(
        text("SELECT count(*) FROM content_reports WHERE content_id = :id"),
        {"id": sixth},
    )
    assert count.scalar_one() == 0


@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "outing", "post"])
async def test_a_content_that_does_not_exist_is_a_404(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    # TG-80 criteri 2
    reporter = await login(client, connection)

    response = await client.post(
        REPORTS,
        json={"content_type": kind, "content_id": str(uuid.uuid7()), "reason": "spam"},
        headers=reporter.headers,
    )

    assert_problem(response, 404, REPORTED_CONTENT_NOT_FOUND)


async def test_a_direct_message_of_others_is_the_same_404_as_a_missing_one(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: nothing tells apart a message you cannot see from none
    sender = await insert_user(connection)
    recipient = await insert_user(connection)
    stranger = await login(client, connection)
    message_id = await insert_direct_message(connection, sender, recipient, "Secret")

    hidden = await client.post(
        REPORTS,
        json={
            "content_type": "direct_message",
            "content_id": str(message_id),
            "reason": "spam",
        },
        headers=stranger.headers,
    )
    missing = await client.post(
        REPORTS,
        json={
            "content_type": "direct_message",
            "content_id": str(uuid.uuid7()),
            "reason": "spam",
        },
        headers=stranger.headers,
    )

    assert_problem(hidden, 404, REPORTED_CONTENT_NOT_FOUND)
    assert_problem(missing, 404, REPORTED_CONTENT_NOT_FOUND)
    for key in ("status", "code", "title", "type"):
        assert hidden.json()[key] == missing.json()[key]
    assert "Secret" not in hidden.text


async def test_a_chat_message_of_a_room_without_access_is_the_same_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: without a subscription the room does not exist for you, and
    # the answer does not leak the excerpt
    author = await insert_user(connection)
    stranger = await login(client, connection)
    message_id = await insert_chat_message(connection, author, "Secret")

    hidden = await client.post(
        REPORTS,
        json={
            "content_type": "chat_message",
            "content_id": str(message_id),
            "reason": "spam",
        },
        headers=stranger.headers,
    )
    missing = await client.post(
        REPORTS,
        json={
            "content_type": "chat_message",
            "content_id": str(uuid.uuid7()),
            "reason": "spam",
        },
        headers=stranger.headers,
    )

    assert_problem(hidden, 404, REPORTED_CONTENT_NOT_FOUND)
    assert_problem(missing, 404, REPORTED_CONTENT_NOT_FOUND)
    for key in ("status", "code", "title", "type"):
        assert hidden.json()[key] == missing.json()[key]
    assert "Secret" not in hidden.text


async def test_the_recipient_of_a_direct_message_reports_it(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    sender = await insert_user(connection)
    recipient = await login(client, connection)
    message_id = await insert_direct_message(connection, sender, recipient.id, "Ei")

    body = await report(client, recipient, "direct_message", message_id)

    assert body["content_excerpt"] == "Ei"


async def test_an_event_cannot_be_reported(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 2: the event comes from the NASA; it is not a reportable type
    reporter = await login(client, connection)

    response = await client.post(
        REPORTS,
        json={
            "content_type": "event",
            "content_id": str(uuid.uuid7()),
            "reason": "spam",
        },
        headers=reporter.headers,
    )

    assert_problem(response, 422, VALIDATION_ERROR)


@pytest.mark.parametrize("kind", ["chat_message", "outing", "post"])
async def test_the_own_content_cannot_be_reported(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    # TG-80 criteri 3
    reporter = await login(client, connection)
    content_id, _ = await _content(connection, kind, reporter.id, reporter.id)

    response = await client.post(
        REPORTS,
        json={"content_type": kind, "content_id": str(content_id), "reason": "spam"},
        headers=reporter.headers,
    )

    assert_problem(response, 422, CANNOT_REPORT_OWN_CONTENT)


async def test_the_own_direct_message_cannot_be_reported(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 3
    reporter = await login(client, connection)
    recipient = await insert_user(connection)
    message_id = await insert_direct_message(connection, reporter.id, recipient, "Ei")

    response = await client.post(
        REPORTS,
        json={
            "content_type": "direct_message",
            "content_id": str(message_id),
            "reason": "spam",
        },
        headers=reporter.headers,
    )

    assert_problem(response, 422, CANNOT_REPORT_OWN_CONTENT)


async def test_an_own_content_report_is_not_stored(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    reporter = await login(client, connection)
    post_id = await insert_post(connection, reporter.id, "Meu")

    await client.post(
        REPORTS,
        json={"content_type": "post", "content_id": str(post_id), "reason": "spam"},
        headers=reporter.headers,
    )

    count = await connection.execute(
        text("SELECT count(*) FROM content_reports WHERE reporter_id = :id"),
        {"id": reporter.id},
    )
    assert count.scalar_one() == 0


async def test_the_same_content_cannot_be_reported_twice(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 3
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Contingut")
    await report(client, reporter, "post", post_id)

    # Another reason does not make it another report.
    response = await client.post(
        REPORTS,
        json={"content_type": "post", "content_id": str(post_id), "reason": "other"},
        headers=reporter.headers,
    )

    assert_problem(response, 409, ALREADY_REPORTED)
    count = await connection.execute(
        text("SELECT count(*) FROM content_reports WHERE reporter_id = :id"),
        {"id": reporter.id},
    )
    assert count.scalar_one() == 1


async def test_another_person_can_report_the_same_content(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    first = await login(client, connection)
    second = await login(client, connection)
    post_id = await insert_post(connection, author, "Contingut")
    await report(client, first, "post", post_id)

    body = await report(client, second, "post", post_id)

    assert body["reporter_id"] == str(second.id)


async def test_details_over_500_characters_are_a_422(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Contingut")

    response = await client.post(
        REPORTS,
        json={
            "content_type": "post",
            "content_id": str(post_id),
            "reason": "spam",
            "details": "d" * 501,
        },
        headers=reporter.headers,
    )

    assert_problem(response, 422, REPORT_DETAILS_TOO_LONG)


@pytest.mark.parametrize(
    "overrides",
    [
        {"reason": "boring"},
        {"reason": None},
        {"content_type": "image"},
        {"content_id": "not-a-uuid"},
        {"status": "reviewed"},  # the status is not the reporter's to choose
        {"id": str(uuid.uuid7())},
    ],
    ids=[
        "unknown-reason",
        "null-reason",
        "unknown-type",
        "bad-id",
        "extra-status",
        "extra-id",
    ],
)
async def test_a_malformed_body_is_a_422(
    client: AsyncClient, connection: AsyncConnection, overrides: dict[str, Any]
) -> None:
    reporter = await login(client, connection)
    payload = {
        "content_type": "post",
        "content_id": str(uuid.uuid7()),
        "reason": "spam",
    } | overrides

    response = await client.post(REPORTS, json=payload, headers=reporter.headers)

    assert_problem(response, 422, VALIDATION_ERROR)


@pytest.mark.parametrize("missing", ["content_type", "content_id", "reason"])
async def test_a_missing_required_field_is_a_422(
    client: AsyncClient, connection: AsyncConnection, missing: str
) -> None:
    reporter = await login(client, connection)
    payload = {
        "content_type": "post",
        "content_id": str(uuid.uuid7()),
        "reason": "spam",
    }
    del payload[missing]

    response = await client.post(REPORTS, json=payload, headers=reporter.headers)

    assert_problem(response, 422, VALIDATION_ERROR)


# --- roles: criteri 5 ----------


async def test_a_plain_user_cannot_read_the_queue(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 5
    user = await login(client, connection)

    response = await client.get(QUEUE, headers=user.headers)

    assert_problem(response, 403, INSUFFICIENT_ROLE)


async def test_a_plain_user_cannot_resolve_a_report(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 5
    reporter, created = await a_reported_post(client, connection)

    response = await client.patch(
        f"{QUEUE}/{created['id']}",
        json={"status": "reviewed"},
        headers=reporter.headers,
    )

    assert_problem(response, 403, INSUFFICIENT_ROLE)
    assert (await stored(connection, created["id"]))["status"] == "pending"


async def test_the_role_is_checked_before_the_report_is_looked_up(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # A plain user learns nothing about which report ids exist.
    user = await login(client, connection)

    response = await client.patch(
        f"{QUEUE}/{uuid.uuid7()}", json={"status": "reviewed"}, headers=user.headers
    )

    assert_problem(response, 403, INSUFFICIENT_ROLE)


@pytest.mark.parametrize("role", ["moderator", "admin"])
async def test_the_staff_reads_the_queue(
    client: AsyncClient, connection: AsyncConnection, role: str
) -> None:
    # TG-80 criteri 5
    _, created = await a_reported_post(client, connection)
    member = await staff(client, connection, role)

    response = await client.get(QUEUE, headers=member.headers)

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"items", "next_cursor"}
    assert created["id"] in [item["id"] for item in body["items"]]


@pytest.mark.parametrize("role", ["moderator", "admin"])
async def test_the_staff_resolves_a_report(
    client: AsyncClient, connection: AsyncConnection, role: str
) -> None:
    # TG-80 criteri 5
    _, created = await a_reported_post(client, connection)
    member = await staff(client, connection, role)

    response = await client.patch(
        f"{QUEUE}/{created['id']}", json={"status": "reviewed"}, headers=member.headers
    )

    assert response.status_code == 200, response.text


# --- the queue: criteri 6 ----------


async def test_the_queue_shows_the_report_with_the_reported_content(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 6: the content (excerpt) goes with the report
    reporter, created = await a_reported_post(client, connection, "Text denunciat")
    moderator = await staff(client, connection)

    response = await client.get(QUEUE, headers=moderator.headers)

    item = next(i for i in response.json()["items"] if i["id"] == created["id"])
    assert item == created
    assert item["content_excerpt"] == "Text denunciat"
    assert item["reporter_id"] == str(reporter.id)


async def test_the_queue_defaults_to_the_pending_reports(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 6
    _, pending = await a_reported_post(client, connection)
    _, resolved = await a_reported_post(client, connection)
    moderator = await staff(client, connection)
    await client.patch(
        f"{QUEUE}/{resolved['id']}",
        json={"status": "reviewed"},
        headers=moderator.headers,
    )

    response = await client.get(QUEUE, params={"limit": 50}, headers=moderator.headers)

    ids = [item["id"] for item in response.json()["items"]]
    assert pending["id"] in ids
    assert resolved["id"] not in ids
    assert {item["status"] for item in response.json()["items"]} == {"pending"}


@pytest.mark.parametrize("status", ["reviewed", "dismissed"])
async def test_the_queue_filters_by_status(
    client: AsyncClient, connection: AsyncConnection, status: str
) -> None:
    # TG-80 criteri 6
    _, wanted = await a_reported_post(client, connection)
    _, other = await a_reported_post(client, connection)
    _, pending = await a_reported_post(client, connection)
    moderator = await staff(client, connection)
    resolutions = {"reviewed": "dismissed", "dismissed": "reviewed"}
    await client.patch(
        f"{QUEUE}/{wanted['id']}", json={"status": status}, headers=moderator.headers
    )
    await client.patch(
        f"{QUEUE}/{other['id']}",
        json={"status": resolutions[status]},
        headers=moderator.headers,
    )

    response = await client.get(
        QUEUE, params={"status": status, "limit": 50}, headers=moderator.headers
    )

    ids = [item["id"] for item in response.json()["items"]]
    assert wanted["id"] in ids
    assert other["id"] not in ids
    assert pending["id"] not in ids
    assert {item["status"] for item in response.json()["items"]} == {status}


async def test_the_queue_filters_by_content_type(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 6
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post = await report(
        client, reporter, "post", await insert_post(connection, author, "P")
    )
    outing = await report(
        client, reporter, "outing", await insert_outing(connection, author, "O")
    )
    moderator = await staff(client, connection)

    response = await client.get(
        QUEUE, params={"content_type": "outing", "limit": 50}, headers=moderator.headers
    )

    ids = [item["id"] for item in response.json()["items"]]
    assert outing["id"] in ids
    assert post["id"] not in ids
    assert {i["content_type"] for i in response.json()["items"]} == {"outing"}


async def test_the_queue_combines_the_status_and_the_type_filters(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post = await report(
        client, reporter, "post", await insert_post(connection, author, "P")
    )
    outing = await report(
        client, reporter, "outing", await insert_outing(connection, author, "O")
    )
    moderator = await staff(client, connection)
    await client.patch(
        f"{QUEUE}/{post['id']}", json={"status": "dismissed"}, headers=moderator.headers
    )

    response = await client.get(
        QUEUE,
        params={"status": "dismissed", "content_type": "outing", "limit": 50},
        headers=moderator.headers,
    )

    ids = [item["id"] for item in response.json()["items"]]
    assert post["id"] not in ids
    assert outing["id"] not in ids


async def test_the_queue_is_paginated_by_cursor_oldest_first(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteri 6: created_at asc, id asc; walk the pages until the end
    author = await insert_user(connection)
    reporter = await login(client, connection)
    created = [
        await report(
            client, reporter, "post", await insert_post(connection, author, f"P{i}")
        )
        for i in range(5)
    ]
    moderator = await staff(client, connection)

    seen: list[str] = []
    cursor: str | None = None
    while True:
        params: dict[str, Any] = {"limit": 2}
        if cursor is not None:
            params["cursor"] = cursor
        response = await client.get(QUEUE, params=params, headers=moderator.headers)
        assert response.status_code == 200, response.text
        page = response.json()
        assert len(page["items"]) <= 2
        seen.extend(item["id"] for item in page["items"])
        cursor = page["next_cursor"]
        if cursor is None:
            break
        assert len(page["items"]) == 2  # a next page only after a full one

    assert len(seen) == len(set(seen))
    assert [i for i in seen if i in {c["id"] for c in created}] == [
        c["id"] for c in created
    ]


async def test_the_last_page_has_no_next_cursor(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    _, created = await a_reported_post(client, connection)
    moderator = await staff(client, connection)

    response = await client.get(QUEUE, params={"limit": 50}, headers=moderator.headers)

    assert response.json()["next_cursor"] is None
    assert created["id"] in [item["id"] for item in response.json()["items"]]


async def test_the_queue_is_empty_when_there_is_nothing_to_review(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    moderator = await staff(client, connection)

    response = await client.get(
        QUEUE, params={"status": "reviewed", "limit": 50}, headers=moderator.headers
    )

    assert response.status_code == 200
    assert response.json() == {"items": [], "next_cursor": None}


async def test_a_cursor_that_the_api_did_not_issue_is_a_422(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    moderator = await staff(client, connection)

    response = await client.get(
        QUEUE, params={"cursor": "not-a-cursor"}, headers=moderator.headers
    )

    assert_problem(response, 422, INVALID_CURSOR)


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 51},
        {"limit": "many"},
        {"status": "resolved"},
        {"status": "all"},
        {"content_type": "event"},
        {"content_type": "image"},
    ],
)
async def test_a_malformed_filter_is_a_422(
    client: AsyncClient, connection: AsyncConnection, params: dict[str, Any]
) -> None:
    moderator = await staff(client, connection)

    response = await client.get(QUEUE, params=params, headers=moderator.headers)

    assert_problem(response, 422, VALIDATION_ERROR)


# --- resolve: criteri 7 ----------


@pytest.mark.parametrize("status", ["reviewed", "dismissed"])
async def test_a_moderator_resolves_a_report_and_the_status_is_stored(
    client: AsyncClient, connection: AsyncConnection, status: str
) -> None:
    # TG-80 criteri 7
    _, created = await a_reported_post(client, connection)
    moderator = await staff(client, connection)

    response = await client.patch(
        f"{QUEUE}/{created['id']}", json={"status": status}, headers=moderator.headers
    )

    assert response.status_code == 200, response.text
    assert response.json() == created | {"status": status}
    assert (await stored(connection, created["id"]))["status"] == status


async def test_a_resolved_report_leaves_the_pending_queue_and_enters_its_own(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-80 criteris 6 i 7
    _, created = await a_reported_post(client, connection)
    moderator = await staff(client, connection)
    await client.patch(
        f"{QUEUE}/{created['id']}",
        json={"status": "reviewed"},
        headers=moderator.headers,
    )

    pending = await client.get(QUEUE, params={"limit": 50}, headers=moderator.headers)
    reviewed = await client.get(
        QUEUE, params={"status": "reviewed", "limit": 50}, headers=moderator.headers
    )

    assert created["id"] not in [i["id"] for i in pending.json()["items"]]
    assert created["id"] in [i["id"] for i in reviewed.json()["items"]]


async def test_resolving_changes_only_the_status(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # The reported content and the reporter are not touched (decision of the US).
    reporter, created = await a_reported_post(client, connection)
    moderator = await staff(client, connection)
    before = await stored(connection, created["id"])

    await client.patch(
        f"{QUEUE}/{created['id']}",
        json={"status": "dismissed"},
        headers=moderator.headers,
    )

    after = await stored(connection, created["id"])
    assert after == before | {"status": "dismissed"}


# --- hide the reported content: TG-740 criteri 1 ------------------------------------

TABLES = {
    "chat_message": "chat_messages",
    "direct_message": "direct_messages",
    "outing": "outings",
    "post": "posts",
}


async def hidden_at(
    connection: AsyncConnection, kind: str, content_id: uuid.UUID
) -> Any:
    result = await connection.execute(
        text(f"SELECT hidden_at FROM {TABLES[kind]} WHERE id = :id"),  # noqa: S608
        {"id": content_id},
    )
    return result.scalar_one()


async def resolve(
    client: AsyncClient, moderator: Account, report_id: str, status: str
) -> None:
    response = await client.patch(
        f"{QUEUE}/{report_id}", json={"status": status}, headers=moderator.headers
    )
    assert response.status_code == 200, response.text


@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "outing", "post"])
async def test_tg740_reviewing_a_report_hides_each_kind_of_content(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    # TG-740 criteri 1
    author = await insert_user(connection)
    reporter = await login(client, connection)
    content_id, _ = await _content(connection, kind, author, reporter.id)
    created = await report(client, reporter, kind, content_id)
    assert await hidden_at(connection, kind, content_id) is None

    await resolve(client, await staff(client, connection), created["id"], "reviewed")

    assert await hidden_at(connection, kind, content_id) is not None


async def test_tg740_dismissing_a_report_keeps_the_content_visible(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # TG-740 criteri 1: only a reviewed report hides the content
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Foto")
    created = await report(client, reporter, "post", post_id)

    await resolve(client, await staff(client, connection), created["id"], "dismissed")

    assert await hidden_at(connection, "post", post_id) is None


async def test_tg740_a_second_reviewed_report_keeps_the_first_hiding_time(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # Two people reported the same post before it was hidden: the second review
    # does not move the moment it was hidden.
    author = await insert_user(connection)
    first = await login(client, connection)
    second = await login(client, connection)
    post_id = await insert_post(connection, author, "Foto")
    one = await report(client, first, "post", post_id)
    other = await report(client, second, "post", post_id)
    moderator = await staff(client, connection)
    await resolve(client, moderator, one["id"], "reviewed")
    hidden = await hidden_at(connection, "post", post_id)

    await resolve(client, moderator, other["id"], "reviewed")

    assert await hidden_at(connection, "post", post_id) == hidden


async def test_tg740_a_report_that_loses_the_race_hides_nothing(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # The compare-and-set and the hiding go in one transaction: a resolution that
    # finds the report already resolved (409) does not touch the content.
    author = await insert_user(connection)
    reporter = await login(client, connection)
    post_id = await insert_post(connection, author, "Foto")
    created = await report(client, reporter, "post", post_id)
    moderator = await staff(client, connection)
    await resolve(client, moderator, created["id"], "dismissed")

    response = await client.patch(
        f"{QUEUE}/{created['id']}",
        json={"status": "reviewed"},
        headers=moderator.headers,
    )

    assert_problem(response, 409, REPORT_ALREADY_RESOLVED)
    assert await hidden_at(connection, "post", post_id) is None


@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "outing", "post"])
async def test_tg740_a_hidden_content_cannot_be_reported_again(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    # Already hidden: the same 404 as a content that does not exist.
    author = await insert_user(connection)
    reporter = await login(client, connection)
    content_id, _ = await _content(connection, kind, author, reporter.id)
    created = await report(client, reporter, kind, content_id)
    await resolve(client, await staff(client, connection), created["id"], "reviewed")
    other = await login(client, connection)
    if kind in ("chat_message", "direct_message"):
        # The other reader of the room or the conversation: the same access.
        other = reporter
        await connection.execute(
            text("DELETE FROM content_reports WHERE id = :id"),
            {"id": uuid.UUID(created["id"])},
        )

    response = await client.post(
        REPORTS,
        json={"content_type": kind, "content_id": str(content_id), "reason": "spam"},
        headers=other.headers,
    )

    assert_problem(response, 404, REPORTED_CONTENT_NOT_FOUND)


async def test_tg740_a_message_of_the_room_of_a_hidden_outing_cannot_be_reported(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    # The chat treats the room of a hidden outing as if it did not exist, so a
    # report of one of its messages gets the same 404 and none of its text.
    author = await insert_user(connection)
    reporter = await login(client, connection)
    message_id = await insert_outing_chat_message(
        connection, author, "Secret", participants=[reporter.id]
    )
    await connection.execute(
        text(
            "UPDATE outings SET hidden_at = now() WHERE id = ("
            "SELECT r.outing_id FROM chat_rooms r"
            " JOIN chat_messages m ON m.room_id = r.id WHERE m.id = :id)"
        ),
        {"id": message_id},
    )

    response = await client.post(
        REPORTS,
        json={
            "content_type": "chat_message",
            "content_id": str(message_id),
            "reason": "spam",
        },
        headers=reporter.headers,
    )

    assert_problem(response, 404, REPORTED_CONTENT_NOT_FOUND)
    assert "Secret" not in response.text


async def test_a_report_that_does_not_exist_is_a_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    moderator = await staff(client, connection)

    response = await client.patch(
        f"{QUEUE}/{uuid.uuid7()}",
        json={"status": "reviewed"},
        headers=moderator.headers,
    )

    assert_problem(response, 404, REPORT_NOT_FOUND)


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("reviewed", "reviewed"),
        ("reviewed", "dismissed"),
        ("dismissed", "reviewed"),
        ("dismissed", "dismissed"),
    ],
)
async def test_a_resolved_report_cannot_be_resolved_again(
    client: AsyncClient, connection: AsyncConnection, first: str, second: str
) -> None:
    # TG-80 criteri 7: the first resolution stays
    _, created = await a_reported_post(client, connection)
    moderator = await staff(client, connection)
    await client.patch(
        f"{QUEUE}/{created['id']}", json={"status": first}, headers=moderator.headers
    )

    response = await client.patch(
        f"{QUEUE}/{created['id']}", json={"status": second}, headers=moderator.headers
    )

    assert_problem(response, 409, REPORT_ALREADY_RESOLVED)
    assert (await stored(connection, created["id"]))["status"] == first


@pytest.mark.parametrize(
    "payload",
    [
        {"status": "pending"},
        {"status": "resolved"},
        {"status": None},
        {},
        {"status": "reviewed", "details": "no"},
    ],
    ids=["pending", "unknown", "null", "empty", "extra-field"],
)
async def test_a_status_that_is_not_a_resolution_is_a_422(
    client: AsyncClient, connection: AsyncConnection, payload: dict[str, Any]
) -> None:
    _, created = await a_reported_post(client, connection)
    moderator = await staff(client, connection)

    response = await client.patch(
        f"{QUEUE}/{created['id']}", json=payload, headers=moderator.headers
    )

    assert_problem(response, 422, VALIDATION_ERROR)
    assert (await stored(connection, created["id"]))["status"] == "pending"


async def test_a_report_id_that_is_not_a_uuid_is_a_422(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    moderator = await staff(client, connection)

    response = await client.patch(
        f"{QUEUE}/not-a-uuid", json={"status": "reviewed"}, headers=moderator.headers
    )

    assert_problem(response, 422, VALIDATION_ERROR)


# --- TG-81 (#711): what is not approved yet cannot be reported -------------------


@pytest.mark.parametrize("status", ["pending", "in_review"])
@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "post"])
async def test_tg81_t5_a_content_not_approved_yet_is_the_same_404_as_a_missing_one(
    client: AsyncClient, connection: AsyncConnection, kind: str, status: str
) -> None:
    # Until it is approved, nobody but its author sees it: no oracle, no excerpt.
    author = await insert_user(connection)
    reporter = await login(client, connection)
    content_id, excerpt = await _content(connection, kind, author, reporter.id, status)

    hidden = await client.post(
        REPORTS,
        json={"content_type": kind, "content_id": str(content_id), "reason": "spam"},
        headers=reporter.headers,
    )
    missing = await client.post(
        REPORTS,
        json={"content_type": kind, "content_id": str(uuid.uuid7()), "reason": "spam"},
        headers=reporter.headers,
    )

    assert_problem(hidden, 404, REPORTED_CONTENT_NOT_FOUND)
    assert_problem(missing, 404, REPORTED_CONTENT_NOT_FOUND)
    for key in ("status", "code", "title", "type"):
        assert hidden.json()[key] == missing.json()[key]
    assert excerpt not in hidden.text
    count = await connection.execute(
        text("SELECT count(*) FROM content_reports WHERE content_id = :id"),
        {"id": content_id},
    )
    assert count.scalar_one() == 0


@pytest.mark.parametrize("kind", ["chat_message", "direct_message", "post"])
async def test_tg81_t5_an_approved_content_is_reported_as_before(
    client: AsyncClient, connection: AsyncConnection, kind: str
) -> None:
    author = await insert_user(connection)
    reporter = await login(client, connection)
    content_id, excerpt = await _content(
        connection, kind, author, reporter.id, "approved"
    )

    response = await client.post(
        REPORTS,
        json={"content_type": kind, "content_id": str(content_id), "reason": "spam"},
        headers=reporter.headers,
    )

    assert response.status_code == 201, response.text
    assert response.json()["content_excerpt"] == excerpt
