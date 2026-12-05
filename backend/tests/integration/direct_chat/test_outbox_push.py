"""TG-65: offline push is attempted by the dispatcher after commit."""

import os
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, async_sessionmaker

from app.domain.direct_chat.models import DirectMessage
from app.infrastructure.direct_chat.outbox import DirectOutboxDispatcher
from app.infrastructure.direct_chat.repository import SqlDirectMessageRepository
from tests.integration.direct_chat.test_direct_outbox_integration import (
    RecordingBroadcaster,
    make_message,
    pending,
)
from tests.integration.direct_chat.test_direct_outbox_integration import (
    _preexisting_data_is_kept as _preexisting_data_is_kept,
)
from tests.integration.direct_chat.test_direct_outbox_integration import (
    _schema_at_head as _schema_at_head,
)
from tests.integration.direct_chat.test_direct_outbox_integration import (
    connection as connection,
)
from tests.integration.direct_chat.test_direct_outbox_integration import (
    factory as factory,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires its host",
)


class OfflineBroadcaster(RecordingBroadcaster):
    async def deliver(
        self, message: DirectMessage, *, recipient_id: uuid.UUID, origin: str | None
    ) -> int:
        await super().deliver(message, recipient_id=recipient_id, origin=origin)
        return 0


class RecordingPush:
    def __init__(self, *, fail: bool = False) -> None:
        self.fail = fail
        self.sent: list[tuple[uuid.UUID, DirectMessage]] = []

    async def notify(self, recipient_id: uuid.UUID, message: DirectMessage) -> None:
        if self.fail:
            raise RuntimeError("synthetic failure")
        self.sent.append((recipient_id, message))


@pytest.mark.parametrize("push_failure", [False, True])
async def test_tg65_offline_push_is_best_effort_after_delivery(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    push_failure: bool,
) -> None:
    message = await make_message(factory)
    await SqlDirectMessageRepository(factory).add(message)
    broadcaster = OfflineBroadcaster()
    push = RecordingPush(fail=push_failure)

    await DirectOutboxDispatcher(factory, broadcaster, push).dispatch_once()

    assert await pending(connection, message.id) == 0
    assert [item.id for item in broadcaster.delivered] == [message.id]
    assert [item.id for _, item in push.sent] == ([] if push_failure else [message.id])


async def test_tg740_a_pending_message_hidden_before_dispatch_is_not_delivered(
    connection: AsyncConnection, factory: async_sessionmaker[AsyncSession]
) -> None:
    # TG-740 (review de la PR #234): un lliurament pendent que la moderacio
    # oculta mentrestant no surt pel WebSocket ni per la push amb el text
    message = await make_message(factory)
    await SqlDirectMessageRepository(factory).add(message)
    await connection.execute(
        text("UPDATE direct_messages SET hidden_at = now() WHERE id = :id"),
        {"id": message.id},
    )
    broadcaster = OfflineBroadcaster()
    push = RecordingPush()

    await DirectOutboxDispatcher(factory, broadcaster, push).dispatch_once()

    assert broadcaster.delivered == []
    assert push.sent == []
    assert await pending(connection, message.id) == 0
