from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.supervision.supervision_service import SupervisionService
from app.infrastructure.cache.dependencies import CacheDep
from app.infrastructure.supervision.repository import SqlSupervisionRepository


def get_supervision_service(
    conn: HTTPConnection, cache: CacheDep
) -> SupervisionService:
    # Light object over the session factory and the lock built in the lifespan, and
    # the Redis cache. One lock per process: there is a single one (ADR-0017).
    state = conn.app.state
    return SupervisionService(
        SqlSupervisionRepository(state.session_factory),
        cache,
        lock=state.supervision_metrics_lock,
    )


SupervisionServiceDep = Annotated[SupervisionService, Depends(get_supervision_service)]
