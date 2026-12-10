"""TG-81 (task 5/8, #711, review): the outbox loop logs a failed pass without the
message content: only the error type, never its message nor the traceback."""

import asyncio
import logging
import uuid
from collections.abc import Callable
from typing import cast

import pytest
from pydantic import TypeAdapter
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.direct_chat.models import DirectMessage
from app.infrastructure.direct_chat.outbox import DirectOutboxDispatcher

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


class SilentBroadcaster:
    async def deliver(
        self, message: DirectMessage, *, recipient_id: uuid.UUID, origin: str | None
    ) -> int:
        raise AssertionError("nothing is delivered in this test")


class BrokenSessions:
    """Session factory that always raises; after ``limit`` calls it cancels the
    loop, so ``run`` ends even if it never sleeps."""

    def __init__(self, error: Exception, limit: int = 3) -> None:
        self.error = error
        self.limit = limit
        self.calls = 0

    def __call__(self) -> AsyncSession:
        self.calls += 1
        if self.calls > self.limit:
            raise asyncio.CancelledError
        raise self.error


@pytest.mark.parametrize(
    "make_error",
    [_runtime_error, _validation_error],
    ids=["RuntimeError", "ValidationError"],
)
async def test_tg81_t5_a_failed_pass_of_run_is_logged_without_the_text(
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
    make_error: Callable[[], Exception],
) -> None:
    # TG-81 (#711, review): el bucle no mor i el log de la passada fallida porta el
    # tipus d'error, mai el missatge de l'excepcio ni la traca
    error = make_error()
    assert SECRET in str(error)  # the error does carry the text
    sessions = BrokenSessions(error)
    sleeps: list[float] = []

    async def cancel_at_first_sleep(seconds: float) -> None:
        sleeps.append(seconds)
        raise asyncio.CancelledError

    monkeypatch.setattr(
        "app.infrastructure.direct_chat.outbox.asyncio.sleep", cancel_at_first_sleep
    )
    dispatcher = DirectOutboxDispatcher(
        cast(async_sessionmaker[AsyncSession], sessions), SilentBroadcaster()
    )

    with (
        caplog.at_level(logging.DEBUG, logger=OUTBOX_LOGGER),
        pytest.raises(asyncio.CancelledError),
    ):
        await dispatcher.run()

    assert sessions.calls == 1
    assert len(sleeps) == 1
    records = [r for r in caplog.records if r.name == OUTBOX_LOGGER]
    assert [r.levelno for r in records] == [logging.ERROR]
    assert type(error).__name__ in records[0].getMessage()
    logged = caplog.text + "".join(r.getMessage() for r in records)
    assert SECRET not in logged
    assert "Traceback" not in caplog.text
    assert all(r.exc_info is None and r.exc_text is None for r in records)
