from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.reports.report_service import ReportService
from app.infrastructure.reports.content import SqlReportableContent
from app.infrastructure.reports.repository import SqlContentReportRepository


def get_report_service(conn: HTTPConnection) -> ReportService:
    # Light objects over the engine created in the lifespan.
    factory = conn.app.state.session_factory
    return ReportService(
        SqlContentReportRepository(factory), SqlReportableContent(factory)
    )


ReportServiceDep = Annotated[ReportService, Depends(get_report_service)]
