from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.notifications.notification_preference_service import (
    NotificationPreferenceService,
)
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)


def get_notification_preference_service(
    conn: HTTPConnection,
) -> NotificationPreferenceService:
    # Light objects over the engine created in the lifespan.
    return NotificationPreferenceService(
        SqlNotificationPreferenceRepository(conn.app.state.session_factory)
    )


NotificationPreferenceServiceDep = Annotated[
    NotificationPreferenceService, Depends(get_notification_preference_service)
]
