"""SqlContentReportRepository against PostgreSQL for real (TG-80, criteris 3, 4, 6
i 7): storage, the UNIQUE of reporter + content (also under a race), the
filters of the queue, its order and its cursor.

Real commits (the race needs two sessions). Each test removes only its own users,
and with them their reports (ON DELETE CASCADE), so the database is left as found.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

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
    ReportStatus,
)
from app.domain.shared.errors import ConflictError, NotFoundError
from app.domain.users.models import User
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.reports.repository import SqlContentReportRepository
from app.infrastructure.users.repository import SqlUserRepository

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

PREFIX = "report-repo"
NOW = datetime(2026, 12, 1, 10, 0, 0, tzinfo=UTC)
# Explicit, without relying on the cascade the migration test checks.
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM content_reports WHERE reporter_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
)
COUNT_OF_REPORTER = text(
    "SELECT count(*) FROM content_reports WHERE reporter_id = :reporter"
)


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%@%"})
        await engine.dispose()


@pytest.fixture
def sessions(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture
def repo(sessions: async_sessionmaker[AsyncSession]) -> SqlContentReportRepository:
    return SqlContentReportRepository(sessions)


async def _user(sessions: async_sessionmaker[AsyncSession]) -> User:
    unique = f"{PREFIX}-{uuid.uuid4().hex}"
    return await SqlUserRepository(sessions).add(
        User.create(
            google_sub=f"sub-{unique}",
            email=f"{unique}@example.test",
            display_name="Ada",
        )
    )


def _report(
    reporter: User,
    *,
    content_type: ReportedContentType = ReportedContentType.post,
    content_id: uuid.UUID | None = None,
    reason: ReportReason = ReportReason.spam,
    details: str | None = None,
    excerpt: str = "Contingut denunciat",
    created_at: datetime = NOW,
    report_id: uuid.UUID | None = None,
) -> ContentReport:
    return ContentReport.create(
        reporter_id=reporter.id,
        content_type=content_type,
        content_id=content_id or uuid.uuid7(),
        reason=reason,
        details=details,
        content_excerpt=excerpt,
        now=created_at,
        id=report_id,
    )


async def _count(engine: AsyncEngine, reporter: User) -> int:
    async with engine.connect() as connection:
        result = await connection.execute(COUNT_OF_REPORTER, {"reporter": reporter.id})
        return int(result.scalar_one())


# --- storage: criteri 1 -----------------------------------------------------------


async def test_a_stored_report_is_read_back_whole(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 4: desada com a pending, amb l'excerpt i els detalls
    reporter = await _user(sessions)
    report = _report(
        reporter,
        content_type=ReportedContentType.outing,
        reason=ReportReason.harassment,
        details="M'insulta",
        excerpt="Sortida a Montsec",
    )

    added = await repo.add(report)
    fetched = await repo.get(report.id)

    assert added == report
    assert fetched == report
    assert fetched is not None
    assert fetched.status is ReportStatus.pending
    assert fetched.created_at == NOW


async def test_a_report_without_details_keeps_them_empty(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)
    report = _report(reporter)

    await repo.add(report)

    fetched = await repo.get(report.id)
    assert fetched is not None
    assert fetched.details is None


async def test_an_unknown_report_is_none(repo: SqlContentReportRepository) -> None:
    assert await repo.get(uuid.uuid7()) is None


async def test_the_full_excerpt_and_details_fit_the_columns(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)
    report = _report(reporter, details="d" * 500, excerpt="e" * 500)

    await repo.add(report)

    fetched = await repo.get(report.id)
    assert fetched is not None
    assert (len(fetched.details or ""), len(fetched.content_excerpt)) == (500, 500)


# --- update: criteri 7 -------------------------------------------------------------


async def test_update_persists_the_resolution(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 7
    reporter = await _user(sessions)
    report = await repo.add(_report(reporter))

    updated = await repo.update(report.resolve(ReportStatus.reviewed))

    assert updated.status is ReportStatus.reviewed
    fetched = await repo.get(report.id)
    assert fetched is not None
    assert fetched.status is ReportStatus.reviewed
    # Nothing else changed: the excerpt is a snapshot.
    assert fetched.model_copy(update={"status": ReportStatus.pending}) == report


async def test_update_of_an_already_resolved_report_is_a_conflict(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 7: only a pending report can be resolved; the update is a
    # compare-and-set on the stored status, so a stale copy cannot overwrite it.
    reporter = await _user(sessions)
    pending = await repo.add(_report(reporter))
    await repo.update(pending.resolve(ReportStatus.reviewed))

    with pytest.raises(ConflictError) as error:
        await repo.update(pending.resolve(ReportStatus.dismissed))

    assert error.value.code == REPORT_ALREADY_RESOLVED
    fetched = await repo.get(pending.id)
    assert fetched is not None
    assert fetched.status is ReportStatus.reviewed


async def test_update_of_a_report_that_was_never_added_is_not_found(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)
    ghost = _report(reporter)

    with pytest.raises(NotFoundError) as error:
        await repo.update(ghost.resolve(ReportStatus.reviewed))

    assert error.value.code == REPORT_NOT_FOUND


async def test_two_concurrent_resolutions_of_the_same_report_keep_the_first(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 7: two moderators read the report as pending and resolve it at
    # once; the get-then-update of a service would let the last one win in silence.
    # The status condition of the UPDATE decides: the loser is a 409, not an overwrite.
    reporter = await _user(sessions)
    pending = await repo.add(_report(reporter))

    results = await asyncio.gather(
        repo.update(pending.resolve(ReportStatus.reviewed)),
        repo.update(pending.resolve(ReportStatus.dismissed)),
        return_exceptions=True,
    )

    winners = [r for r in results if isinstance(r, ContentReport)]
    losers = [r for r in results if isinstance(r, BaseException)]
    assert len(winners) == 1
    assert len(losers) == 1
    assert isinstance(losers[0], ConflictError)
    assert losers[0].code == REPORT_ALREADY_RESOLVED
    fetched = await repo.get(pending.id)
    assert fetched is not None
    assert fetched.status is winners[0].status


# --- UNIQUE: criteri 3 --------------------------------------------------------------


async def test_a_second_report_of_the_same_content_is_already_reported(
    repo: SqlContentReportRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # TG-80 criteri 3
    reporter = await _user(sessions)
    content_id = uuid.uuid7()
    await repo.add(_report(reporter, content_id=content_id))

    with pytest.raises(ConflictError) as error:
        # Another reason does not make it another report.
        await repo.add(
            _report(reporter, content_id=content_id, reason=ReportReason.other)
        )

    assert error.value.code == ALREADY_REPORTED
    assert await _count(engine, reporter) == 1


async def test_the_same_content_can_be_reported_by_another_reporter(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    first, second = await _user(sessions), await _user(sessions)
    content_id = uuid.uuid7()

    await repo.add(_report(first, content_id=content_id))
    other = await repo.add(_report(second, content_id=content_id))

    assert await repo.get(other.id) == other


async def test_the_same_id_of_another_content_type_is_another_content(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)
    content_id = uuid.uuid7()

    await repo.add(
        _report(reporter, content_type=ReportedContentType.post, content_id=content_id)
    )
    other = await repo.add(
        _report(
            reporter,
            content_type=ReportedContentType.outing,
            content_id=content_id,
        )
    )

    assert await repo.get(other.id) == other


async def test_a_report_of_another_content_is_not_a_duplicate(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)

    await repo.add(_report(reporter))
    other = await repo.add(_report(reporter))

    assert await repo.get(other.id) == other


async def test_two_concurrent_reports_of_the_same_content_keep_one(
    repo: SqlContentReportRepository,
    sessions: async_sessionmaker[AsyncSession],
    engine: AsyncEngine,
) -> None:
    # TG-80 criteri 3: the check-then-insert of a service would let both in; the
    # UNIQUE of the table decides, and the loser is an ALREADY_REPORTED, not a 500.
    reporter = await _user(sessions)
    content_id = uuid.uuid7()

    results = await asyncio.gather(
        repo.add(_report(reporter, content_id=content_id)),
        repo.add(_report(reporter, content_id=content_id)),
        return_exceptions=True,
    )

    stored = [r for r in results if isinstance(r, ContentReport)]
    rejected = [r for r in results if isinstance(r, BaseException)]
    assert len(stored) == 1
    assert len(rejected) == 1
    assert isinstance(rejected[0], ConflictError)
    assert rejected[0].code == ALREADY_REPORTED
    assert await _count(engine, reporter) == 1


# --- the queue: criteri 6 ----------------------------------------------------------


async def _ids(
    repo: SqlContentReportRepository, reporter: User, **filters: object
) -> list[uuid.UUID]:
    """Ids of this test's reports in the listing (the table may hold others)."""
    page = await repo.list_reports(limit=50, **filters)  # type: ignore[arg-type]
    return [r.id for r in page.reports if r.reporter_id == reporter.id]


async def test_the_queue_lists_only_the_reports_of_the_status(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 6: per defecte, les pendents
    reporter = await _user(sessions)
    pending = await repo.add(_report(reporter))
    reviewed = await repo.add(_report(reporter))
    dismissed = await repo.add(_report(reporter))
    await repo.update(reviewed.resolve(ReportStatus.reviewed))
    await repo.update(dismissed.resolve(ReportStatus.dismissed))

    assert await _ids(repo, reporter, status=ReportStatus.pending) == [pending.id]
    assert await _ids(repo, reporter, status=ReportStatus.reviewed) == [reviewed.id]
    assert await _ids(repo, reporter, status=ReportStatus.dismissed) == [dismissed.id]


async def test_the_queue_filters_by_content_type(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 6
    reporter = await _user(sessions)
    post = await repo.add(_report(reporter, content_type=ReportedContentType.post))
    outing = await repo.add(_report(reporter, content_type=ReportedContentType.outing))

    assert await _ids(
        repo,
        reporter,
        status=ReportStatus.pending,
        content_type=ReportedContentType.post,
    ) == [post.id]
    assert await _ids(
        repo,
        reporter,
        status=ReportStatus.pending,
        content_type=ReportedContentType.outing,
    ) == [outing.id]
    assert set(await _ids(repo, reporter, status=ReportStatus.pending)) == {
        post.id,
        outing.id,
    }


async def test_the_queue_is_oldest_first_with_the_id_as_tiebreak(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 6: created_at asc, id asc (reports of the same instant exist)
    reporter = await _user(sessions)
    newest = _report(reporter, created_at=NOW + timedelta(minutes=5))
    oldest = _report(reporter, created_at=NOW)
    same_a = _report(reporter, created_at=NOW + timedelta(minutes=1))
    same_b = _report(reporter, created_at=NOW + timedelta(minutes=1))
    for report in (newest, same_b, oldest, same_a):  # not in order on purpose
        await repo.add(report)
    tied = sorted((same_a.id, same_b.id))

    assert await _ids(repo, reporter, status=ReportStatus.pending) == [
        oldest.id,
        *tied,
        newest.id,
    ]


async def test_the_cursor_is_exclusive_and_next_cursor_only_comes_with_more(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    # TG-80 criteri 6: paginació per cursor. Each worker has its own database and the
    # API tests roll back, so the queue holds only the reports of this test.
    reporter = await _user(sessions)
    reports = [
        await repo.add(_report(reporter, created_at=NOW + timedelta(minutes=i)))
        for i in range(5)
    ]
    ids = [r.id for r in reports]

    first = await repo.list_reports(status=ReportStatus.pending, limit=2)
    assert [r.id for r in first.reports] == ids[0:2]
    assert first.next_cursor == _cursor_of(reports[1])

    second = await repo.list_reports(
        status=ReportStatus.pending, after=first.next_cursor, limit=2
    )
    # Exclusive: the report of the cursor is not repeated.
    assert [r.id for r in second.reports] == ids[2:4]
    assert second.next_cursor == _cursor_of(reports[3])

    third = await repo.list_reports(
        status=ReportStatus.pending, after=second.next_cursor, limit=2
    )
    assert [r.id for r in third.reports] == ids[4:5]
    assert third.next_cursor is None


async def test_a_page_that_ends_exactly_at_the_last_report_has_no_next_cursor(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)
    reports = [
        await repo.add(_report(reporter, created_at=NOW + timedelta(minutes=i)))
        for i in range(3)
    ]

    page = await repo.list_reports(status=ReportStatus.pending, limit=3)

    assert [r.id for r in page.reports] == [r.id for r in reports]
    assert page.next_cursor is None


def _cursor_of(report: ContentReport) -> ReportCursor:
    return ReportCursor(created_at=report.created_at, id=report.id)


async def test_the_status_filter_applies_with_the_cursor(
    repo: SqlContentReportRepository, sessions: async_sessionmaker[AsyncSession]
) -> None:
    reporter = await _user(sessions)
    first = await repo.add(_report(reporter, created_at=NOW))
    second = await repo.add(_report(reporter, created_at=NOW + timedelta(minutes=1)))
    await repo.update(second.resolve(ReportStatus.dismissed))

    page = await repo.list_reports(
        status=ReportStatus.pending, after=_cursor_of(first), limit=50
    )

    assert second.id not in [r.id for r in page.reports]
