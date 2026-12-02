from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from app.domain.scheduler.ports import JobScheduler

EVENT_NOTIFICATIONS_JOB = "event-notifications"


def register_jobs(
    scheduler: JobScheduler,
    event_notifications: EventNotificationService,
    *,
    interval_seconds: float,
) -> None:
    """Single place where periodic jobs are registered.

    Each feature adds its own job here; the scheduler configuration is never
    touched. The services are built by the lifespan with the same classes as the
    HTTP providers (ADR-0017).
    """

    async def send_event_reminders() -> None:
        await event_notifications.run()

    scheduler.add_interval_job(
        EVENT_NOTIFICATIONS_JOB, send_event_reminders, seconds=interval_seconds
    )
