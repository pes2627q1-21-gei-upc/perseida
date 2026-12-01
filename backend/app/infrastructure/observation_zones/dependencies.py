from typing import Annotated

import httpx
from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.domain.observation_zones.ports import CloudForecastSource
from app.infrastructure.cache.dependencies import CacheDep
from app.infrastructure.observation_zones.config import OpenMeteoSettings
from app.infrastructure.observation_zones.open_meteo import (
    OpenMeteoCloudForecastClient,
)


def open_meteo_timeout(settings: OpenMeteoSettings) -> httpx.Timeout:
    """Timeouts of the HTTP client the lifespan opens for Open-Meteo."""
    return httpx.Timeout(
        settings.open_meteo_timeout_seconds,
        connect=settings.open_meteo_connect_timeout_seconds,
    )


def build_cloud_forecast_source(
    settings: OpenMeteoSettings, http: httpx.AsyncClient
) -> CloudForecastSource:
    """Called once, in the lifespan (TG-69, ADR-0037)."""
    return OpenMeteoCloudForecastClient(
        http, settings.open_meteo_url, settings.open_meteo_timeout_seconds
    )


def get_sky_conditions_service(
    conn: HTTPConnection, cache: CacheDep
) -> SkyConditionsService:
    # Light object over the source and the lock built in the lifespan, and the
    # Redis cache. One lock per process: there is a single one (ADR-0003).
    state = conn.app.state
    return SkyConditionsService(
        state.cloud_forecast_source, cache, lock=state.sky_conditions_lock
    )


SkyConditionsServiceDep = Annotated[
    SkyConditionsService, Depends(get_sky_conditions_service)
]
