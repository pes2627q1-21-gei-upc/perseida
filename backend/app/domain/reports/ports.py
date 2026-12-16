import uuid
from typing import Protocol

from app.domain.reports.models import (
    ContentReport,
    ReportCursor,
    ReportedContent,
    ReportedContentType,
    ReportRepositoryPage,
    ReportStatus,
)


class ContentReportRepository(Protocol):
    """Storage and retrieval port for content reports."""

    async def add(self, report: ContentReport) -> ContentReport:
        """Persist a new report.

        Raises:
            ConflictError: ``ALREADY_REPORTED`` if the reporter already reported
                that content.
        """
        ...

    async def get(self, report_id: uuid.UUID) -> ContentReport | None:
        """Find a report by its identifier."""
        ...

    async def update(self, report: ContentReport) -> ContentReport:
        """Persist the resolution of a report, only if it is still pending.

        Compare-and-set: of two concurrent resolutions the first one is kept. If
        the resolution hides the content (``report.hides_content``), the content
        is hidden in the same transaction.

        Raises:
            NotFoundError: ``REPORT_NOT_FOUND`` if the report does not exist.
            ConflictError: ``REPORT_ALREADY_RESOLVED`` if it is no longer pending.
        """
        ...

    async def list_reports(
        self,
        *,
        status: ReportStatus,
        content_type: ReportedContentType | None = None,
        after: ReportCursor | None = None,
        limit: int = 20,
    ) -> ReportRepositoryPage:
        """Return the reports in ``status``, oldest first (created_at asc, id asc),
        cursor-paginated after the exclusive key, optionally of one content type."""
        ...


class ReportableContent(Protocol):
    """Finds a reportable content across the features that own it.

    Its own port keeps the reports independent of chat, outings and posts.
    """

    async def find(
        self,
        content_type: ReportedContentType,
        content_id: uuid.UUID,
        reporter_id: uuid.UUID,
    ) -> ReportedContent | None:
        """Return the content, or None if it does not exist or ``reporter_id``
        cannot see it (a direct message of another conversation, or a chat message
        of an event she is not subscribed to or an outing she does not take part
        in)."""
        ...


class ReportRateLimiter(Protocol):
    """Per-user counter that limits how often content is reported."""

    async def hit(self, user_id: uuid.UUID) -> bool:
        """Count one report of ``user_id``; return False if the limit is exceeded.

        Raises:
            ExternalServiceError: if the counter is not available.
        """
        ...
