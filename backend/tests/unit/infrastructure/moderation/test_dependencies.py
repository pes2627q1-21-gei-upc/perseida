"""build_moderation_worker, the wiring of the moderation worker (TG-81, task 4/8).

No database nor network: building the worker connects to nothing. The behaviour
of the built worker is checked against PostgreSQL and a simulated service in
``tests/integration/moderation/test_moderation_worker_e2e.py``.
"""

import logging
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.application.moderation.worker import ModerationWorker
from app.domain.moderation.ports import ModeratedContent
from app.infrastructure.moderation import dependencies as moderation_dependencies
from app.infrastructure.moderation.config import ModerationSettings
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeModerationStatusNotifier,
)

BASE_URL = "http://moderation.test:8000"


class NoContent:
    """The worker is not run: the content adapter is only handed over."""

    async def load(self, item: object) -> None:
        return None

    async def apply(
        self, item: object, verdict: object, *, now: object, category: object = None
    ) -> None:
        return None

    async def outcome(self, item: object) -> None:
        return None


CONTENT: ModeratedContent = NoContent()
LISTENER = FakeApprovedContentListener([])
NOTIFIER = FakeModerationStatusNotifier()


@pytest.fixture
async def sessions() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    # Nothing connects until a session runs a statement.
    engine = create_async_engine("postgresql+asyncpg://user:pass@127.0.0.1:1/none")
    try:
        yield async_sessionmaker(engine, expire_on_commit=False)
    finally:
        await engine.dispose()


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient() as client:
        yield client


def _settings(*, enabled: bool) -> ModerationSettings:
    return ModerationSettings(moderation_url=BASE_URL, moderation_enabled=enabled)


def _off_notices(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [
        record
        for record in caplog.records
        if record.levelno >= logging.INFO
        and record.name.startswith("app.")
        and "moderation" in record.getMessage().lower()
    ]


async def test_tg81_enabled_builds_a_worker(
    sessions: async_sessionmaker[AsyncSession],
    http: httpx.AsyncClient,
    tmp_path: Path,
) -> None:
    # TG-81 MODERATION_ENABLED: what the built worker does is checked end to end.
    worker = moderation_dependencies.build_moderation_worker(
        _settings(enabled=True),
        sessions,
        http,
        tmp_path,
        content=CONTENT,
        listener=LISTENER,
        notifier=NOTIFIER,
    )

    assert isinstance(worker, ModerationWorker)


async def test_tg81_disabled_builds_a_worker_without_service_and_says_so(
    sessions: async_sessionmaker[AsyncSession],
    http: httpx.AsyncClient,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-81 MODERATION_ENABLED: off approves without the service; the log says so.
    caplog.set_level(logging.INFO)

    worker = moderation_dependencies.build_moderation_worker(
        _settings(enabled=False),
        sessions,
        http,
        tmp_path,
        content=CONTENT,
        listener=LISTENER,
        notifier=NOTIFIER,
    )

    assert isinstance(worker, ModerationWorker)
    [notice] = _off_notices(caplog)
    assert notice.levelno == logging.WARNING
