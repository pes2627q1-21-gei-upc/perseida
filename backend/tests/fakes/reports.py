import uuid

from app.application.shared.errors import ExternalServiceError
from app.domain.reports.errors import (
    ALREADY_REPORTED,
    REPORT_ALREADY_RESOLVED,
    REPORT_NOT_FOUND,
)
from app.domain.reports.models import (
    ContentReport,
    ReportCursor,
    ReportedContent,
    ReportedContentType,
    ReportRepositoryPage,
    ReportStatus,
)
from app.domain.shared.errors import ConflictError, NotFoundError


class FakeContentReportRepository:
    """In-memory ContentReportRepository for unit testing.

    Mirrors the port contract: a second report of the same content by the same
    reporter raises ``ConflictError(ALREADY_REPORTED)``, ``update`` is a
    compare-and-set that only persists the resolution of a stored report that is
    still pending (``ConflictError(REPORT_ALREADY_RESOLVED)`` if it is already
    resolved, ``NotFoundError(REPORT_NOT_FOUND)`` if it does not exist), and
    listings go oldest first with an exclusive cursor.
    """

    def __init__(self, reports: list[ContentReport] | None = None) -> None:
        self.reports: dict[uuid.UUID, ContentReport] = {}
        for report in reports or []:
            self.reports[report.id] = report

    async def add(self, report: ContentReport) -> ContentReport:
        key = (report.reporter_id, report.content_type, report.content_id)
        for existing in self.reports.values():
            existing_key = (
                existing.reporter_id,
                existing.content_type,
                existing.content_id,
            )
            if existing_key == key:
                raise ConflictError(ALREADY_REPORTED)
        self.reports[report.id] = report
        return report

    async def get(self, report_id: uuid.UUID) -> ContentReport | None:
        return self.reports.get(report_id)

    async def update(self, report: ContentReport) -> ContentReport:
        stored = self.reports.get(report.id)
        if stored is None:
            raise NotFoundError(REPORT_NOT_FOUND, f"Report {report.id} does not exist")
        if stored.status is not ReportStatus.pending:
            raise ConflictError(REPORT_ALREADY_RESOLVED, "Report is already resolved")
        self.reports[report.id] = report
        return report

    async def list_reports(
        self,
        *,
        status: ReportStatus,
        content_type: ReportedContentType | None = None,
        after: ReportCursor | None = None,
        limit: int = 20,
    ) -> ReportRepositoryPage:
        matching = [
            r
            for r in self.reports.values()
            if r.status == status
            and (content_type is None or r.content_type == content_type)
        ]
        # Oldest first (created_at asc, id asc), exclusive cursor.
        matching.sort(key=lambda r: (r.created_at, r.id))
        if after is not None:
            matching = [
                r
                for r in matching
                if (r.created_at, r.id) > (after.created_at, after.id)
            ]
        page = matching[:limit]
        next_cursor = None
        if len(matching) > limit:
            last = page[-1]
            next_cursor = ReportCursor(created_at=last.created_at, id=last.id)
        return ReportRepositoryPage(reports=page, next_cursor=next_cursor)


class FakeReportableContent:
    """In-memory ReportableContent: knows the reportable contents it was given."""

    def __init__(
        self,
        contents: dict[tuple[ReportedContentType, uuid.UUID], ReportedContent]
        | None = None,
    ) -> None:
        self.contents = contents or {}

    async def find(
        self,
        content_type: ReportedContentType,
        content_id: uuid.UUID,
        reporter_id: uuid.UUID,
    ) -> ReportedContent | None:
        return self.contents.get((content_type, content_id))


class FakeReportRateLimiter:
    """ReportRateLimiter fake: allows, denies or fails, and records every hit."""

    def __init__(self, *, allowed: bool = True, fails: bool = False) -> None:
        self.allowed = allowed
        self.fails = fails
        self.hits: list[uuid.UUID] = []

    async def hit(self, user_id: uuid.UUID) -> bool:
        self.hits.append(user_id)
        if self.fails:
            raise ExternalServiceError("PUBSUB_UNAVAILABLE")
        return self.allowed
