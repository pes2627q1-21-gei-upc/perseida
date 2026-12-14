"""The periodic purge of the expired 24-hour stories (TG-68, task TG-840): its
setting, its registration and the env templates that document the setting."""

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
from app.infrastructure.scheduler import jobs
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
        self.jobs: dict[str, tuple[Callable[[], Awaitable[None]], float]] = {}

    def add_interval_job(
        self, name: str, func: Callable[[], Awaitable[None]], *, seconds: float
    ) -> None:
        self.jobs[name] = (func, seconds)


class StubNotifications:
    def __init__(self) -> None:
        self.runs = 0

    async def run(self) -> RunSummary:
        self.runs += 1
        return RunSummary(events_reviewed=0, sent=0, skipped=0, errors=0)


class StubStories:
    def __init__(self) -> None:
        self.purges = 0

    async def purge_expired(self) -> int:
        self.purges += 1
        return 0


def _register(
    scheduler: RecordingScheduler,
    notifications: StubNotifications,
    stories: StubStories,
    *,
    purge_seconds: int = 600,
) -> None:
    register_jobs(
        scheduler,
        cast(EventNotificationService, notifications),
        cast(StoryService, stories),
        daily_image=MagicMock(),
        interval_seconds=90,
        stories_purge_interval_seconds=purge_seconds,
    )


def test_tg840_the_purge_interval_defaults_to_fifteen_minutes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("STORIES_PURGE_INTERVAL_SECONDS", raising=False)

    assert SchedulerSettings(_env_file=None).stories_purge_interval_seconds == 900


def test_tg840_the_purge_interval_is_read_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STORIES_PURGE_INTERVAL_SECONDS", "120")

    assert SchedulerSettings(_env_file=None).stories_purge_interval_seconds == 120


@pytest.mark.parametrize("value", ["0", "-5"])
def test_tg840_a_non_positive_purge_interval_is_rejected(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("STORIES_PURGE_INTERVAL_SECONDS", value)

    with pytest.raises(ValidationError):
        SchedulerSettings(_env_file=None)


def test_tg840_the_purge_job_has_a_stable_name() -> None:
    assert jobs.STORIES_PURGE_JOB == "stories-purge"


def test_tg840_register_jobs_adds_the_purge_job_with_its_interval() -> None:
    scheduler = RecordingScheduler()

    _register(scheduler, StubNotifications(), StubStories(), purge_seconds=600)

    assert {name: seconds for name, (_, seconds) in scheduler.jobs.items()} == {
        "event-notifications": 90,
        "stories-purge": 600,
        "daily-image": 90,
    }


async def test_tg840_the_purge_job_runs_the_purge_and_nothing_else() -> None:
    scheduler = RecordingScheduler()
    notifications = StubNotifications()
    stories = StubStories()
    _register(scheduler, notifications, stories)
    purge, _ = scheduler.jobs["stories-purge"]

    assert stories.purges == 0
    await purge()

    assert stories.purges == 1
    assert notifications.runs == 0


@pytest.mark.parametrize("path", ENV_EXAMPLES, ids=lambda p: p.parent.name or "root")
def test_tg840_every_env_example_documents_the_purge_interval(path: Path) -> None:
    lines = path.read_text(encoding="utf-8").splitlines()

    assert "STORIES_PURGE_INTERVAL_SECONDS=900" in lines
