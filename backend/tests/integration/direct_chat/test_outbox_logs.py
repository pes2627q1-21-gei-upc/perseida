"""TG-81 (task 5/8, #711, review): the direct outbox logs carry no message content.

An exception raised while delivering, pushing or processing an outbox item may carry
the text of the message in its message (a ``ValidationError`` of the row, an error of
the broadcaster or of the push). The outbox logs keep the same level and idea, but only
with data without content: the ``message_id`` and ``type(error).__name__``; never the
error message nor the traceback (``exc_info``), like ``ModerationWorker``.
"""

import logging
import os
import uuid
from collections.abc import Callable
from typing import cast

import pytest
from pydantic import TypeAdapter
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, async_sessionmaker

from app.domain.direct_chat.models import DirectMessage
from app.infrastructure.direct_chat.outbox import DirectOutboxDispatcher
from app.infrastructure.direct_chat.repository import SqlDirectMessageRepository
from tests.integration.direct_chat.test_direct_outbox_integration import (
    RecordingBroadcaster,
    attempts,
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

SECRET = "Ens veiem a cal Tet a les deu"
OUTBOX_LOGGER = "app.infrastructure.direct_chat.outbox"


def _runtime_error() -> Exception:
    return RuntimeError(SECRET)


def _validation_error() -> Exception:
    try:
        TypeAdapter(int).validate_python(SECRET)
    except Exception as error:
        return error
    raise AssertionError("the synthetic ValidationError was not raised")


ERRORS: list[Callable[[], Exception]] = [_runtime_error, _validation_error]
ERROR_IDS = ["RuntimeError", "ValidationError"]


async def _stored_secret(factory: async_sessionmaker[AsyncSession]) -> DirectMessage:
    message = (await make_message(factory)).model_copy(update={"text": SECRET})
    await SqlDirectMessageRepository(factory).add(message)
    return message


def _outbox_records(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.name == OUTBOX_LOGGER]


def _records_of(
    caplog: pytest.LogCaptureFixture, message_id: uuid.UUID
) -> list[logging.LogRecord]:
    return [r for r in _outbox_records(caplog) if str(message_id) in r.getMessage()]


def assert_no_content_nor_trace(caplog: pytest.LogCaptureFixture) -> None:
    records = _outbox_records(caplog)
    assert records, "the outbox logged nothing"
    logged = caplog.text + "".join(r.getMessage() for r in records)
    assert SECRET not in logged
    assert "Traceback" not in caplog.text
    assert all(r.exc_info is None and r.exc_text is None for r in records)


@pytest.mark.parametrize("make_error", ERRORS, ids=ERROR_IDS)
async def test_tg81_t5_a_failed_delivery_is_logged_without_the_text(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    caplog: pytest.LogCaptureFixture,
    make_error: Callable[[], Exception],
) -> None:
    # TG-81 (#711, review): el log del reintent porta l'id i el tipus d'error, mai
    # el missatge de l'excepcio ni la traca, que poden portar el text
    message = await _stored_secret(factory)
    error = make_error()
    assert SECRET in str(error)  # the error does carry the text

    class FailingBroadcaster(RecordingBroadcaster):
        async def deliver(
            self,
            item: DirectMessage,
            *,
            recipient_id: uuid.UUID,
            origin: str | None,
        ) -> int:
            if item.id == message.id:
                raise error
            return await super().deliver(item, recipient_id=recipient_id, origin=origin)

    with caplog.at_level(logging.DEBUG, logger=OUTBOX_LOGGER):
        await DirectOutboxDispatcher(factory, FailingBroadcaster()).dispatch_once()

    records = _records_of(caplog, message.id)
    assert [r.levelno for r in records] == [logging.WARNING]
    assert type(error).__name__ in records[0].getMessage()
    assert_no_content_nor_trace(caplog)
    assert await pending(connection, message.id) == 1
    assert await attempts(connection, message.id) == 1


@pytest.mark.parametrize("make_error", ERRORS, ids=ERROR_IDS)
async def test_tg81_t5_a_failed_push_is_logged_without_the_text(
    connection: AsyncConnection,
    factory: async_sessionmaker[AsyncSession],
    caplog: pytest.LogCaptureFixture,
    make_error: Callable[[], Exception],
) -> None:
    # TG-81 (#711, review): la push fallida es best effort i el seu log no porta el
    # text del missatge
    message = await _stored_secret(factory)
    error = make_error()
    assert SECRET in str(error)

    class OfflineBroadcaster(RecordingBroadcaster):
        async def deliver(
            self,
            item: DirectMessage,
            *,
            recipient_id: uuid.UUID,
            origin: str | None,
        ) -> int:
            await super().deliver(item, recipient_id=recipient_id, origin=origin)
            return 0

    class FailingPush:
        def __init__(self) -> None:
            self.calls = 0

        async def notify(self, recipient_id: uuid.UUID, item: DirectMessage) -> None:
            self.calls += 1
            if item.id == message.id:
                raise error

    push = FailingPush()
    with caplog.at_level(logging.DEBUG, logger=OUTBOX_LOGGER):
        await DirectOutboxDispatcher(
            factory, OfflineBroadcaster(), push
        ).dispatch_once()

    assert push.calls >= 1
    records = _records_of(caplog, message.id)
    assert [r.levelno for r in records] == [logging.WARNING]
    assert type(error).__name__ in records[0].getMessage()
    assert_no_content_nor_trace(caplog)
    assert await pending(connection, message.id) == 0


class FailingAfter:
    """Session factory that opens ``ok_calls`` real sessions and then raises the
    error on every call; ``limit`` bounds the calls if a loop does not stop."""

    def __init__(
        self,
        real: async_sessionmaker[AsyncSession],
        ok_calls: int,
        error: Exception,
        limit: int = 500,
    ) -> None:
        self.real = real
        self.ok_calls = ok_calls
        self.error = error
        self.limit = limit
        self.calls = 0

    def __call__(self) -> AsyncSession:
        self.calls += 1
        if self.calls > self.limit:
            raise AssertionError("the outbox kept opening sessions")
        if self.calls > self.ok_calls:
            raise self.error
        return self.real()


@pytest.mark.parametrize("make_error", ERRORS, ids=ERROR_IDS)
async def test_tg81_t5_a_failed_outbox_item_is_logged_without_the_text(
    factory: async_sessionmaker[AsyncSession],
    caplog: pytest.LogCaptureFixture,
    make_error: Callable[[], Exception],
) -> None:
    # TG-81 (#711, review): l'error que surt del processament d'un element es
    # registra amb l'id i el tipus, sense el missatge de l'excepcio ni la traca
    message = await _stored_secret(factory)
    error = make_error()
    assert SECRET in str(error)
    # The scan opens the first session; processing each item opens the next ones.
    sessions = FailingAfter(factory, ok_calls=1, error=error)
    dispatcher = DirectOutboxDispatcher(
        cast(async_sessionmaker[AsyncSession], sessions), RecordingBroadcaster()
    )

    with caplog.at_level(logging.DEBUG, logger=OUTBOX_LOGGER):
        assert await dispatcher.dispatch_once() == 0

    records = _records_of(caplog, message.id)
    assert [r.levelno for r in records] == [logging.ERROR]
    assert type(error).__name__ in records[0].getMessage()
    assert_no_content_nor_trace(caplog)
