from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.follows.follow_service import FollowService
from app.infrastructure.achievements.dependencies import get_achievement_service
from app.infrastructure.follows.repository import SqlFollowRepository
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
