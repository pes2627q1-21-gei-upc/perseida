from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.supervision.supervision_service import SupervisionService
from app.infrastructure.cache.dependencies import CacheDep
from app.infrastructure.supervision.repository import SqlSupervisionRepository


def get_supervision_service(
    conn: HTTPConnection, cache: CacheDep
) -> SupervisionService:
    # Light object over the session factory of the lifespan and the Redis cache.
    return SupervisionService(
        SqlSupervisionRepository(conn.app.state.session_factory), cache
    )


SupervisionServiceDep = Annotated[SupervisionService, Depends(get_supervision_service)]
