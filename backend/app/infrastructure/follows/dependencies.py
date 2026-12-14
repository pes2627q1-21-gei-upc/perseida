from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.follows.follow_service import FollowService
from app.domain.follows.ports import FollowerNotifier
from app.infrastructure.achievements.dependencies import get_achievement_service
from app.infrastructure.follows.push_notifier import FcmFollowerNotifier
from app.infrastructure.follows.repository import SqlFollowRepository
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)
from app.infrastructure.users.repository import SqlUserRepository


def get_follow_service(conn: HTTPConnection) -> FollowService:
    # Light objects over the engine created in the lifespan.
    session_factory = conn.app.state.session_factory
    return FollowService(
        SqlFollowRepository(session_factory),
        SqlUserRepository(session_factory),
        get_achievement_service(conn),
    )


FollowServiceDep = Annotated[FollowService, Depends(get_follow_service)]


def get_follower_notifier(conn: HTTPConnection) -> FollowerNotifier | None:
    # Without a push service (an app built without its lifespan) nobody is told.
    push_service = getattr(conn.app.state, "push_service", None)
    if push_service is None:
        return None
    session_factory = conn.app.state.session_factory
    return FcmFollowerNotifier(
        push_service,
        SqlUserRepository(session_factory),
        SqlNotificationPreferenceRepository(session_factory),
    )


FollowerNotifierDep = Annotated[FollowerNotifier | None, Depends(get_follower_notifier)]
