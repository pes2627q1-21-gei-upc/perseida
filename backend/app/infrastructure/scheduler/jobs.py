from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from app.application.stories.story_service import StoryService
from app.domain.scheduler.ports import JobScheduler

EVENT_NOTIFICATIONS_JOB = "event-notifications"
STORIES_PURGE_JOB = "stories-purge"


def register_jobs(
    scheduler: JobScheduler,
    event_notifications: EventNotificationService,
    stories: StoryService,
    *,
    interval_seconds: float,
    stories_purge_interval_seconds: float,
) -> None:
    """Single place where periodic jobs are registered.

    Each feature adds its own job here; the scheduler configuration is never
    touched. The services are built by the lifespan with the same classes as the
    HTTP providers (ADR-0017).
    """

    async def send_event_reminders() -> None:
        await event_notifications.run()

    async def purge_expired_stories() -> None:
        await stories.purge_expired()

    scheduler.add_interval_job(
        EVENT_NOTIFICATIONS_JOB, send_event_reminders, seconds=interval_seconds
    )
    scheduler.add_interval_job(
        STORIES_PURGE_JOB,
        purge_expired_stories,
        seconds=stories_purge_interval_seconds,
    )
