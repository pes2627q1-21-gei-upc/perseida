import logging
import uuid

from pydantic import BaseModel, ConfigDict

from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import ExternalServiceError, RateLimitedError
from app.domain.reports.errors import (
    CANNOT_REPORT_OWN_CONTENT,
    INVALID_CURSOR,
    REPORT_NOT_FOUND,
    REPORTED_CONTENT_NOT_FOUND,
)
from app.domain.reports.models import (
    ContentReport,
    ReportCursor,
    ReportedContentType,
    ReportReason,
    ReportStatus,
)
from app.domain.reports.ports import (
    ContentReportRepository,
    ReportableContent,
    ReportRateLimiter,
)
from app.domain.shared.errors import BusinessRuleViolation, NotFoundError

logger = logging.getLogger(__name__)

MAX_PAGE_SIZE = 50


class ReportPage(BaseModel):
    """A page of reports with an opaque string cursor for the next page."""

    model_config = ConfigDict(frozen=True)

    reports: list[ContentReport]
    next_cursor: str | None = None


class ReportService:
    """Application use cases for reporting content and reviewing the reports."""

    def __init__(
        self,
        reports: ContentReportRepository,
        content: ReportableContent,
        limiter: ReportRateLimiter,
        *,
        retry_after_seconds: int,
    ) -> None:
        self._reports = reports
        self._content = content
        self._limiter = limiter
        self._retry_after_seconds = retry_after_seconds

    async def _check_report_rate(self, reporter_id: uuid.UUID) -> None:
        # Fail open: Redis is only a cache (ADR-0005), so a down counter
        # must not block reporting content.
        try:
            allowed = await self._limiter.hit(reporter_id)
        except ExternalServiceError:
            logger.warning(
                "Report rate limiter unavailable; allowing the report",
                exc_info=True,
            )
            return
        if not allowed:
            raise RateLimitedError(RATE_LIMITED, retry_after=self._retry_after_seconds)

    async def create_report(
        self,
        reporter_id: uuid.UUID,
        content_type: ReportedContentType,
        content_id: uuid.UUID,
        reason: ReportReason,
        details: str | None = None,
    ) -> ContentReport:
        """Report a content. The repository rejects a repeated report."""
        await self._check_report_rate(reporter_id)
        content = await self._content.find(content_type, content_id, reporter_id)
        if content is None:
            raise NotFoundError(
                REPORTED_CONTENT_NOT_FOUND,
                f"{content_type} {content_id} does not exist",
            )
        if content.author_id == reporter_id:
            raise BusinessRuleViolation(
                CANNOT_REPORT_OWN_CONTENT, "Own content cannot be reported"
            )
        report = ContentReport.create(
            reporter_id=reporter_id,
            content_type=content_type,
            content_id=content_id,
            reason=reason,
            details=details,
            content_excerpt=content.excerpt,
            content_image_path=content.image_path,
        )
        return await self._reports.add(report)

    async def list_reports(
        self,
        *,
        status: ReportStatus = ReportStatus.pending,
        content_type: ReportedContentType | None = None,
        cursor: str | None = None,
        limit: int = 20,
    ) -> ReportPage:
        """List reports of a status, oldest first, cursor-paginated."""
        after = None
        if cursor is not None:
            created_at, id_ = decode_cursor(cursor, INVALID_CURSOR)
            after = ReportCursor(created_at=created_at, id=id_)
        page = await self._reports.list_reports(
            status=status,
            content_type=content_type,
            after=after,
            limit=max(1, min(limit, MAX_PAGE_SIZE)),
        )
        next_cursor = (
            encode_cursor(page.next_cursor.created_at, page.next_cursor.id)
            if page.next_cursor is not None
            else None
        )
        return ReportPage(reports=page.reports, next_cursor=next_cursor)

    async def resolve_report(
        self,
        report_id: uuid.UUID,
        status: ReportStatus,
        moderator_id: uuid.UUID,
    ) -> ContentReport:
        """Resolve a pending report as reviewed or dismissed."""
        report = await self._reports.get(report_id)
        if report is None:
            raise NotFoundError(REPORT_NOT_FOUND, f"Report {report_id} does not exist")
        resolved = await self._reports.update(report.resolve(status))
        logger.info(
            "Report %s resolved as %s by moderator %s",
            report_id,
            status.value,
            moderator_id,
        )
        return resolved
