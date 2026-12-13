"""The job of the picture of the day and where it gets its date (TG-878)."""

from datetime import date
from typing import cast
from unittest.mock import AsyncMock, MagicMock

from app.application.notifications.daily_image_notification_service import (
    DailyImageNotificationService,
)
from app.infrastructure.notifications.daily_image import ApodDailyImageSource

from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from app.application.stories.story_service import StoryService
from app.domain.apod.models import Apod, MediaType
from app.infrastructure.scheduler import jobs
from tests.unit.infrastructure.scheduler.test_stories_purge_job import (
    RecordingScheduler,
)


async def test_tg878_register_jobs_adds_the_daily_image_job() -> None:
    scheduler = RecordingScheduler()
    daily_image = MagicMock()
    daily_image.run = AsyncMock()

    jobs.register_jobs(
        scheduler,
        cast(EventNotificationService, MagicMock()),
        cast(StoryService, MagicMock()),
        daily_image=cast(DailyImageNotificationService, daily_image),
        interval_seconds=90,
        stories_purge_interval_seconds=600,
    )

    job, seconds = scheduler.jobs["daily-image"]
    await job()
    assert seconds == 90
    daily_image.run.assert_awaited_once_with()


async def test_tg878_the_date_is_the_one_of_the_picture_of_the_day() -> None:
    provider = MagicMock()
    provider.get_today = AsyncMock(
        return_value=Apod(
            apod_date=date(2026, 12, 13),
            title="Geminids",
            explanation="Meteors",
            media_type=MediaType.IMAGE,
            media_url="https://apod.nasa.gov/apod/image/geminids.jpg",
        )
    )

    assert await ApodDailyImageSource(provider).latest_date() == date(2026, 12, 13)
