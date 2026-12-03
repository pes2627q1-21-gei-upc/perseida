"""Wiring of the report service: per-user limit over Redis (TG-786)."""

import uuid
from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import MagicMock

import pytest
from starlette.requests import HTTPConnection

from app.application.reports.report_service import ReportService
from app.application.shared.errors import RateLimitedError
from app.domain.reports.models import ReportedContentType, ReportReason
from app.infrastructure.reports.config import ReportsSettings
from app.infrastructure.reports.dependencies import (
    get_report_service,
    get_reports_settings,
)


class RecordingRedis:
    """Answers every counter increment with ``count`` and records the calls."""

    def __init__(self, count: int) -> None:
        self.count = count
        self.calls: list[tuple[Any, ...]] = []

    async def eval(self, *args: Any) -> int:
        self.calls.append(args)
        return self.count


def _conn(redis: RecordingRedis) -> HTTPConnection:
    state = SimpleNamespace(session_factory=MagicMock(), redis=redis)
    return cast(HTTPConnection, SimpleNamespace(app=SimpleNamespace(state=state)))


def test_tg786_reports_settings_are_read_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REPORTS_WRITE_RATE_LIMIT", "4")
    get_reports_settings.cache_clear()
    try:
        settings = get_reports_settings()
        assert settings.reports_write_rate_limit == 4
        assert get_reports_settings() is settings
    finally:
        get_reports_settings.cache_clear()


async def test_tg786_service_limits_reports_with_the_reports_counter() -> None:
    # TG-786: limitador Redis amb prefix "reports", els valors de ReportsSettings
    # i la finestra com a Retry-After.
    settings = ReportsSettings(
        _env_file=None,
        reports_write_rate_limit=3,
        reports_write_rate_limit_window_seconds=30,
    )
    redis = RecordingRedis(count=4)  # one over the configured limit
    service = get_report_service(_conn(redis), settings)
    user_id = uuid.uuid7()

    assert isinstance(service, ReportService)
    with pytest.raises(RateLimitedError) as exc:
        await service.create_report(
            user_id, ReportedContentType.post, uuid.uuid7(), ReportReason.spam
        )

    assert exc.value.retry_after == 30
    [(_script, keys, key, window)] = redis.calls
    assert (keys, key, window) == (1, f"ratelimit:reports:{user_id}", 30)
