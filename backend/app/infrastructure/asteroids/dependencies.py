from typing import Annotated

import httpx
from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.asteroids.asteroid_service import AsteroidService
from app.infrastructure.asteroids.config import JplSettings
from app.infrastructure.asteroids.jpl_client import JplClient
from app.infrastructure.cache.dependencies import CacheDep


def jpl_timeout(settings: JplSettings) -> httpx.Timeout:
    """Timeouts of the HTTP client the lifespan opens for JPL."""
    return httpx.Timeout(
        settings.jpl_timeout_seconds, connect=settings.jpl_connect_timeout_seconds
    )


def build_jpl_client(settings: JplSettings, http: httpx.AsyncClient) -> JplClient:
    """Called once, in the lifespan (TG-54, ADR-0039)."""
    return JplClient(http, settings.jpl_api_url, settings.jpl_timeout_seconds)


def get_asteroid_service(conn: HTTPConnection, cache: CacheDep) -> AsteroidService:
    # Light object over the client and the locks built in the lifespan, and the
    # Redis cache. One lock per source and process: there is a single one
    # (ADR-0003).
    state = conn.app.state
    return AsteroidService(
        state.jpl,
        state.jpl,
        cache,
        approaches_lock=state.asteroids_approaches_lock,
        risks_lock=state.asteroids_risks_lock,
    )


AsteroidServiceDep = Annotated[AsteroidService, Depends(get_asteroid_service)]
