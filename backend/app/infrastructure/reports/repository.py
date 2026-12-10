import uuid

from sqlalchemy import select, tuple_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col

from app.domain.reports.errors import (
    ALREADY_REPORTED,
    REPORT_ALREADY_RESOLVED,
    REPORT_NOT_FOUND,
)
from app.domain.reports.models import (
    ContentReport,
    ReportCursor,
    ReportedContentType,
    ReportReason,
    ReportRepositoryPage,
    ReportStatus,
)
from app.domain.shared.errors import ConflictError, NotFoundError
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.reports.content import hide_content
from app.infrastructure.reports.tables import ContentReportRow

_UNIQUE_REPORT = "uq_content_reports_reporter_content"


def _to_domain(row: ContentReportRow) -> ContentReport:
    return ContentReport(
        id=row.id,
        reporter_id=row.reporter_id,
        content_type=ReportedContentType(row.content_type),
        content_id=row.content_id,
        reason=ReportReason(row.reason),
        details=row.details,
        content_excerpt=row.content_excerpt,
        content_image_path=row.content_image_path,
        status=ReportStatus(row.status),
        created_at=row.created_at,
    )


class SqlContentReportRepository:
    """PostgreSQL storage of content reports; the queue is keyset-paginated."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def add(self, report: ContentReport) -> ContentReport:
        row = ContentReportRow(
            id=report.id,
            reporter_id=report.reporter_id,
            content_type=report.content_type.value,
            content_id=report.content_id,
            reason=report.reason.value,
            details=report.details,
            content_excerpt=report.content_excerpt,
            content_image_path=report.content_image_path,
            status=report.status.value,
            created_at=report.created_at,
        )
        with database_errors():
            try:
                async with self._session_factory() as session, session.begin():
                    session.add(row)
            except IntegrityError as exc:
                # Only the UNIQUE of reporter + content means "already reported"
                # (it also decides a race between two requests); any other
                # constraint is a different failure.
                if _UNIQUE_REPORT not in str(exc.orig):
                    raise
                raise ConflictError(
                    ALREADY_REPORTED,
                    f"{report.content_type} {report.content_id} is already reported "
                    "by this user",
                ) from None
        return report

    async def get(self, report_id: uuid.UUID) -> ContentReport | None:
        with database_errors():
            async with self._session_factory() as session:
                row = await session.get(ContentReportRow, report_id)
        return None if row is None else _to_domain(row)

    async def update(self, report: ContentReport) -> ContentReport:
        # Compare-and-set: only a pending row is resolved, so of two concurrent
        # resolutions the first one wins and the second sees no row to update.
        statement = (
            update(ContentReportRow)
            .where(
                col(ContentReportRow.id) == report.id,
                col(ContentReportRow.status) == ReportStatus.pending.value,
            )
            .values(status=report.status.value)
            .returning(ContentReportRow)
        )
        with database_errors():
            async with self._session_factory() as session, session.begin():
                row = (await session.execute(statement)).scalar_one_or_none()
                # In the same transaction: a resolution that loses the race hides
                # nothing, and a reviewed report never leaves the content visible.
                if row is not None and report.hides_content:
                    await session.execute(
                        hide_content(report.content_type, report.content_id)
                    )
        if row is not None:
            return _to_domain(row)
        if await self.get(report.id) is None:
            raise NotFoundError(REPORT_NOT_FOUND, f"Report {report.id} does not exist")
        raise ConflictError(
            REPORT_ALREADY_RESOLVED, f"Report {report.id} is already resolved"
        )

    async def list_reports(
        self,
        *,
        status: ReportStatus,
        content_type: ReportedContentType | None = None,
        after: ReportCursor | None = None,
        limit: int = 20,
    ) -> ReportRepositoryPage:
        statement = select(ContentReportRow).where(
            col(ContentReportRow.status) == status.value
        )
        if content_type is not None:
            statement = statement.where(
                col(ContentReportRow.content_type) == content_type.value
            )
        if after is not None:
            # Row comparison: PostgreSQL walks ix_content_reports_status_created_at_id
            # from the cursor instead of scanning the pages already served.
            statement = statement.where(
                tuple_(col(ContentReportRow.created_at), col(ContentReportRow.id))
                > tuple_(after.created_at, after.id)
            )
        statement = statement.order_by(
            col(ContentReportRow.created_at).asc(), col(ContentReportRow.id).asc()
        ).limit(limit + 1)

        with database_errors():
            async with self._session_factory() as session:
                rows = list((await session.scalars(statement)).all())

        reports = [_to_domain(row) for row in rows[:limit]]
        next_cursor = None
        if len(rows) > limit and reports:
            last = reports[-1]
            next_cursor = ReportCursor(created_at=last.created_at, id=last.id)
        return ReportRepositoryPage(reports=reports, next_cursor=next_cursor)
