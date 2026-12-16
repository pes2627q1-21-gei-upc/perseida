from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.reports.report_service import ReportService
from app.infrastructure.chat.rate_limiter import RedisSendRateLimiter
from app.infrastructure.reports.config import ReportsSettings
from app.infrastructure.reports.content import SqlReportableContent
from app.infrastructure.reports.repository import SqlContentReportRepository


@lru_cache
def get_reports_settings() -> ReportsSettings:
    return ReportsSettings()


ReportsSettingsDep = Annotated[ReportsSettings, Depends(get_reports_settings)]


def get_report_service(
    conn: HTTPConnection, settings: ReportsSettingsDep
) -> ReportService:
    # Light objects over the lifespan resources (session factory, Redis).
    state = conn.app.state
    factory = state.session_factory
    window = settings.reports_write_rate_limit_window_seconds
    return ReportService(
        SqlContentReportRepository(factory),
        SqlReportableContent(factory),
        RedisSendRateLimiter(
            state.redis,
            settings.reports_write_rate_limit,
            window,
            key_prefix="reports",
        ),
        retry_after_seconds=window,
    )


ReportServiceDep = Annotated[ReportService, Depends(get_report_service)]
