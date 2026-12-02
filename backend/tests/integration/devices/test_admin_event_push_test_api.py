"""``POST /api/admin/events/{event_id}/push-test`` with PostgreSQL and Redis for
real (TG-75, tasca #775). FCM is ``FakePushSender``.

Contract fixed here: no body, admin only -> 200 ``{"sent": int}`` (the devices of
the caller reached); the reminder of the event in the ``preferred_language`` of the
caller, to the caller only; nothing is recorded in ``event_notification_deliveries``.
The route reads ``app.state.event_notification_service`` (built by the lifespan;
the fixture below builds it like the lifespan will).
"""

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, async_sessionmaker

from app.application.auth.errors import INVALID_SESSION
from app.application.events.event_service import EventService
from app.application.shared.error_codes import INSUFFICIENT_ROLE, PUSH_UNAVAILABLE
from app.domain.events.errors import EVENT_NOT_FOUND
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.notifications.delivery_log import SqlReminderDeliveryLog
from app.infrastructure.notifications.reminder_audience import SqlReminderAudience
from tests.factories.events import make_event
from tests.fakes.cache import FakeCache
from tests.fakes.devices import FakePushSender
from tests.integration.devices.support import (
    Account,
    assert_problem,
    login,
    make_admin,
    new_token,
)

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)


def url(event_id: uuid.UUID | str) -> str:
    return f"/api/admin/events/{event_id}/push-test"


@pytest.fixture(autouse=True)
def _notifications(
    app: FastAPI, factory: async_sessionmaker[AsyncSession]
) -> EventNotificationService:
    repository = SqlEventRepository(factory)
    service = EventNotificationService(
        events=EventService(repository, [], FakeCache()),
        audience=SqlReminderAudience(factory),
        log=SqlReminderDeliveryLog(factory),
        push=app.state.push_service,
        now=lambda: datetime.now(UTC),
        event_repository=repository,
    )
    app.state.event_notification_service = service
    return service


async def stored_event(connection: AsyncConnection) -> uuid.UUID:
    event = make_event(datetime.now(UTC) + timedelta(hours=23))
    await connection.execute(
        text(
            "INSERT INTO astronomical_events (id, source, external_id, title,"
            " summary, category, starts_at, ends_at)"
            " VALUES (:id, 'catalog', :external_id, :title, :summary, :category,"
            " :starts_at, :ends_at)"
        ),
        {
            "id": event.id,
            "external_id": f"admin-push-test-{event.id}",
            "title": event.title,
            "summary": event.summary,
            "category": event.category.value,
            "starts_at": event.starts_at,
            "ends_at": event.ends_at,
        },
    )
    return event.id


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


async def test_the_admin_gets_the_reminder_on_their_own_devices_only(
    client: AsyncClient, connection: AsyncConnection, sender: FakePushSender
) -> None:
    boss = await admin(client, connection)
    other = await login(client)
    mine = [new_token(), new_token()]
    for device_token in mine:
        await register(client, boss, device_token)
    await register(client, other, new_token())
    event_id = await stored_event(connection)

    response = await client.post(url(event_id), headers=boss.headers)

    assert response.status_code == 200
    assert response.json() == {"sent": 2}
    assert len(sender.calls) == 1
    sent_to, notification = sender.calls[0]
    assert sorted(sent_to) == sorted(mine)
    assert notification.data["event_id"] == str(event_id)
    assert notification.data["type"] == "event_reminder"


@pytest.mark.parametrize(
    ("language", "category_label"),
    [("ca", "Esdeveniment lunar"), ("es", "Evento lunar"), ("en", "Lunar event")],
)
async def test_the_text_is_in_the_preferred_language_of_the_admin(
    client: AsyncClient,
    connection: AsyncConnection,
    sender: FakePushSender,
    language: str,
    category_label: str,
) -> None:
    boss = await admin(client, connection)
    await connection.execute(
        text("UPDATE users SET preferred_language = :language WHERE email = :email"),
        {"language": language, "email": boss.email},
    )
    await register(client, boss, new_token())
    event_id = await stored_event(connection)

    response = await client.post(url(event_id), headers=boss.headers)

    assert response.status_code == 200
    assert sender.calls[0][1].title.startswith(category_label)


async def test_nothing_is_recorded_in_the_deliveries(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    boss = await admin(client, connection)
    await register(client, boss, new_token())
    event_id = await stored_event(connection)

    await client.post(url(event_id), headers=boss.headers)

    count = await connection.execute(
        text("SELECT count(*) FROM event_notification_deliveries WHERE event_id = :e"),
        {"e": event_id},
    )
    assert count.scalar_one() == 0


async def test_an_admin_without_devices_gets_sent_zero(
    client: AsyncClient, connection: AsyncConnection, sender: FakePushSender
) -> None:
    boss = await admin(client, connection)
    event_id = await stored_event(connection)

    response = await client.post(url(event_id), headers=boss.headers)

    assert response.status_code == 200
    assert response.json() == {"sent": 0}
    assert sender.calls == []


async def test_an_unknown_event_is_a_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    boss = await admin(client, connection)

    response = await client.post(url(uuid.uuid4()), headers=boss.headers)

    assert_problem(response, 404, EVENT_NOT_FOUND)


async def test_a_bad_event_id_is_a_422(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    boss = await admin(client, connection)

    response = await client.post(url("not-a-uuid"), headers=boss.headers)

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_a_plain_user_is_a_403(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    account = await login(client)
    event_id = await stored_event(connection)

    response = await client.post(url(event_id), headers=account.headers)

    assert_problem(response, 403, INSUFFICIENT_ROLE)


async def test_a_moderator_is_a_403(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    account = await login(client)
    await connection.execute(
        text("UPDATE users SET role = 'moderator' WHERE email = :email"),
        {"email": account.email},
    )

    response = await client.post(url(uuid.uuid4()), headers=account.headers)

    assert_problem(response, 403, INSUFFICIENT_ROLE)


async def test_without_a_session_it_is_a_401(client: AsyncClient) -> None:
    response = await client.post(url(uuid.uuid4()))

    assert_problem(response, 401, INVALID_SESSION)


async def test_a_provider_that_is_down_is_a_503(
    client: AsyncClient, connection: AsyncConnection, sender: FakePushSender
) -> None:
    boss = await admin(client, connection)
    await register(client, boss, new_token())
    event_id = await stored_event(connection)
    sender.fail = True

    response = await client.post(url(event_id), headers=boss.headers)

    assert_problem(response, 503, PUSH_UNAVAILABLE)


def test_the_openapi_exposes_the_event_push_test_operation(app: FastAPI) -> None:
    paths = app.openapi()["paths"]
    operation = paths["/api/admin/events/{event_id}/push-test"]["post"]

    assert operation["operationId"] == "push_test_event"
    assert operation["tags"] == ["admin"]
