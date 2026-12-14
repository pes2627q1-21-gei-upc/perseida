"""The periodic job of the event reminders (TG-75, tasca #774): its setting, its
registration and the env templates that document the setting."""

from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import cast
from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError

from app.application.notifications.event_notification_service import (
    EventNotificationService,
    RunSummary,
)
from app.application.stories.story_service import StoryService
from app.infrastructure.scheduler.config import SchedulerSettings
from app.infrastructure.scheduler.jobs import register_jobs

REPO = Path(__file__).resolve().parents[5]
ENV_EXAMPLES = [
    REPO / ".env.example",
    REPO / "backend" / ".env.example",
    REPO / "infra" / ".env.example",
]


class RecordingScheduler:
    running = False

    def __init__(self) -> None:
        self.jobs: list[tuple[str, Callable[[], Awaitable[None]], float]] = []

    def add_interval_job(
        self, name: str, func: Callable[[], Awaitable[None]], *, seconds: float
    ) -> None:
        self.jobs.append((name, func, seconds))


class StubNotifications:
    def __init__(self) -> None:
        self.runs = 0

    async def run(self) -> RunSummary:
        self.runs += 1
        return RunSummary(events_reviewed=0, sent=0, skipped=0, errors=0)


def test_tg75_the_interval_defaults_to_five_minutes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("EVENT_NOTIFICATIONS_INTERVAL_SECONDS", raising=False)

    assert SchedulerSettings(_env_file=None).event_notifications_interval_seconds == 300


def test_tg75_the_interval_is_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("EVENT_NOTIFICATIONS_INTERVAL_SECONDS", "60")

    assert SchedulerSettings(_env_file=None).event_notifications_interval_seconds == 60


@pytest.mark.parametrize("value", ["0", "-5"])
def test_tg75_a_non_positive_interval_is_rejected(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("EVENT_NOTIFICATIONS_INTERVAL_SECONDS", value)

    with pytest.raises(ValidationError):
        SchedulerSettings(_env_file=None)


async def test_tg75_register_jobs_adds_the_event_notifications_job() -> None:
    scheduler = RecordingScheduler()
    notifications = StubNotifications()

    register_jobs(
        scheduler,
        cast(EventNotificationService, notifications),
        cast(StoryService, object()),
        daily_image=MagicMock(),
        interval_seconds=90,
        stories_purge_interval_seconds=900,
    )

    assert [(name, seconds) for name, _, seconds in scheduler.jobs][:1] == [
        ("event-notifications", 90)
    ]
    assert notifications.runs == 0
    await scheduler.jobs[0][1]()
    assert notifications.runs == 1


@pytest.mark.parametrize("path", ENV_EXAMPLES, ids=lambda p: p.parent.name or "root")
def test_tg75_every_env_example_documents_the_interval(path: Path) -> None:
    lines = path.read_text(encoding="utf-8").splitlines()

    assert "EVENT_NOTIFICATIONS_INTERVAL_SECONDS=300" in lines
