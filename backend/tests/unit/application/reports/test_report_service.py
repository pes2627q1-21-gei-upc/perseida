import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.reports.report_service import ReportService
from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import RateLimitedError
from app.domain.reports.errors import (
    ALREADY_REPORTED,
    CANNOT_REPORT_OWN_CONTENT,
    REPORT_ALREADY_RESOLVED,
    REPORT_NOT_FOUND,
    REPORTED_CONTENT_NOT_FOUND,
)
from app.domain.reports.models import (
    ContentReport,
    ReportedContent,
    ReportedContentType,
    ReportReason,
    ReportStatus,
)
from app.domain.shared.errors import (
    BusinessRuleViolation,
    ConflictError,
    NotFoundError,
    ValidationError,
)
from tests.fakes.reports import (
    FakeContentReportRepository,
    FakeReportableContent,
    FakeReportRateLimiter,
)

REPORTER_ID = uuid.uuid7()
OTHER_REPORTER_ID = uuid.uuid7()
AUTHOR_ID = uuid.uuid7()
MODERATOR_ID = uuid.uuid7()
CONTENT_ID = uuid.uuid7()
EXCERPT = "Compra seguidors barats a la meva web"
T0 = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)


@pytest.fixture
def repo() -> FakeContentReportRepository:
    return FakeContentReportRepository()


@pytest.fixture
def content() -> FakeReportableContent:
    return FakeReportableContent(
        {
            (ReportedContentType.post, CONTENT_ID): ReportedContent(
                author_id=AUTHOR_ID, excerpt=EXCERPT
            )
        }
    )


@pytest.fixture
def limiter() -> FakeReportRateLimiter:
    return FakeReportRateLimiter()


@pytest.fixture
def service(
    repo: FakeContentReportRepository,
    content: FakeReportableContent,
    limiter: FakeReportRateLimiter,
) -> ReportService:
    return ReportService(repo, content, limiter, retry_after_seconds=60)


async def _seed(
    repo: FakeContentReportRepository,
    index: int,
    *,
    content_type: ReportedContentType = ReportedContentType.post,
    status: ReportStatus = ReportStatus.pending,
) -> ContentReport:
    report = ContentReport.create(
        reporter_id=uuid.uuid7(),
        content_type=content_type,
        content_id=uuid.uuid7(),
        reason=ReportReason.spam,
        content_excerpt=f"contingut {index}",
        now=T0 + timedelta(minutes=index),
    ).model_copy(update={"status": status})
    return await repo.add(report)


# --- Crear una denúncia ---


async def test_tg786_create_report_counts_one_hit_for_the_reporter(
    service: ReportService, limiter: FakeReportRateLimiter
) -> None:
    await service.create_report(
        REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
    )
    assert limiter.hits == [REPORTER_ID]


async def test_tg786_create_report_over_the_limit_is_rate_limited(
    repo: FakeContentReportRepository, content: FakeReportableContent
) -> None:
    # TG-786: més denúncies de les permeses a la finestra -> RATE_LIMITED, amb
    # els segons d'espera, i no es desa res.
    service = ReportService(
        repo, content, FakeReportRateLimiter(allowed=False), retry_after_seconds=60
    )
    with pytest.raises(RateLimitedError) as exc:
        await service.create_report(
            REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
        )
    assert exc.value.code == RATE_LIMITED
    assert exc.value.retry_after == 60
    assert repo.reports == {}


async def test_tg786_the_limit_is_checked_before_looking_up_the_content(
    repo: FakeContentReportRepository, content: FakeReportableContent
) -> None:
    # Una usuària al límit no pot sondejar si un contingut existeix.
    service = ReportService(
        repo, content, FakeReportRateLimiter(allowed=False), retry_after_seconds=60
    )
    with pytest.raises(RateLimitedError):
        await service.create_report(
            REPORTER_ID, ReportedContentType.post, uuid.uuid7(), ReportReason.spam
        )


async def test_tg786_create_report_is_allowed_when_the_counter_is_down(
    repo: FakeContentReportRepository,
    content: FakeReportableContent,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Fail open (ADR-0005): Redis caigut no impedeix denunciar.
    service = ReportService(
        repo, content, FakeReportRateLimiter(fails=True), retry_after_seconds=60
    )
    with caplog.at_level(logging.WARNING):
        report = await service.create_report(
            REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
        )
    assert repo.reports[report.id] == report
    assert "rate limiter unavailable" in caplog.text


async def test_create_report_fails_when_the_content_does_not_exist(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    with pytest.raises(NotFoundError) as exc:
        await service.create_report(
            REPORTER_ID, ReportedContentType.post, uuid.uuid7(), ReportReason.spam
        )
    assert exc.value.code == REPORTED_CONTENT_NOT_FOUND
    assert repo.reports == {}


async def test_create_report_fails_for_the_content_of_another_type(
    service: ReportService,
) -> None:
    # El mateix id sota un altre tipus no és el contingut denunciat.
    with pytest.raises(NotFoundError) as exc:
        await service.create_report(
            REPORTER_ID,
            ReportedContentType.chat_message,
            CONTENT_ID,
            ReportReason.spam,
        )
    assert exc.value.code == REPORTED_CONTENT_NOT_FOUND


async def test_create_report_rejects_the_reporters_own_content(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    with pytest.raises(BusinessRuleViolation) as exc:
        await service.create_report(
            AUTHOR_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
        )
    assert exc.value.code == CANNOT_REPORT_OWN_CONTENT
    assert repo.reports == {}


async def test_create_report_stores_a_pending_report_with_the_content_excerpt(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    report = await service.create_report(
        REPORTER_ID,
        ReportedContentType.post,
        CONTENT_ID,
        ReportReason.offensive,
        details="  Ofensiu  ",
    )

    assert repo.reports[report.id] == report
    assert report.status is ReportStatus.pending
    assert report.reporter_id == REPORTER_ID
    assert report.content_type is ReportedContentType.post
    assert report.content_id == CONTENT_ID
    assert report.reason is ReportReason.offensive
    assert report.details == "Ofensiu"
    assert report.content_excerpt == EXCERPT


async def test_tg741_create_report_keeps_the_image_path_of_the_content(
    repo: FakeContentReportRepository,
) -> None:
    content = FakeReportableContent(
        {
            (ReportedContentType.post, CONTENT_ID): ReportedContent(
                author_id=AUTHOR_ID, excerpt=EXCERPT, image_path="posts/abc.jpg"
            )
        }
    )
    service = ReportService(
        repo, content, FakeReportRateLimiter(), retry_after_seconds=60
    )

    report = await service.create_report(
        REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
    )

    assert report.content_image_path == "posts/abc.jpg"
    assert repo.reports[report.id].content_image_path == "posts/abc.jpg"


async def test_create_report_without_details_stores_none(
    service: ReportService,
) -> None:
    report = await service.create_report(
        REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
    )
    assert report.details is None


async def test_create_report_twice_by_the_same_reporter_is_a_conflict(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    await service.create_report(
        REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
    )

    with pytest.raises(ConflictError) as exc:
        await service.create_report(
            REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.other
        )

    assert exc.value.code == ALREADY_REPORTED
    assert len(repo.reports) == 1


async def test_two_reporters_can_report_the_same_content(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    await service.create_report(
        REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
    )
    await service.create_report(
        OTHER_REPORTER_ID, ReportedContentType.post, CONTENT_ID, ReportReason.spam
    )
    assert len(repo.reports) == 2


# --- Resoldre una denúncia ---


async def test_resolve_report_fails_when_it_does_not_exist(
    service: ReportService,
) -> None:
    with pytest.raises(NotFoundError) as exc:
        await service.resolve_report(uuid.uuid7(), ReportStatus.reviewed, MODERATOR_ID)
    assert exc.value.code == REPORT_NOT_FOUND


@pytest.mark.parametrize("target", [ReportStatus.reviewed, ReportStatus.dismissed])
async def test_resolve_report_stores_the_new_status(
    service: ReportService, repo: FakeContentReportRepository, target: ReportStatus
) -> None:
    pending = await _seed(repo, 0)

    resolved = await service.resolve_report(pending.id, target, MODERATOR_ID)

    assert resolved.status is target
    assert repo.reports[pending.id].status is target


async def test_resolve_report_logs_the_report_the_status_and_the_moderator(
    service: ReportService,
    repo: FakeContentReportRepository,
    caplog: pytest.LogCaptureFixture,
) -> None:
    pending = await _seed(repo, 0)

    with caplog.at_level(logging.INFO):
        await service.resolve_report(pending.id, ReportStatus.dismissed, MODERATOR_ID)

    records = [
        r
        for r in caplog.records
        if r.name == "app.application.reports.report_service"
        and r.levelno == logging.INFO
    ]
    assert records
    text = " ".join(f"{r.getMessage()} {r.__dict__}" for r in records)
    assert str(pending.id) in text
    assert "dismissed" in text
    assert str(MODERATOR_ID) in text


async def test_resolve_report_twice_is_a_conflict(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    pending = await _seed(repo, 0)
    await service.resolve_report(pending.id, ReportStatus.reviewed, MODERATOR_ID)

    with pytest.raises(ConflictError) as exc:
        await service.resolve_report(pending.id, ReportStatus.dismissed, MODERATOR_ID)

    assert exc.value.code == REPORT_ALREADY_RESOLVED
    assert repo.reports[pending.id].status is ReportStatus.reviewed


async def test_resolve_report_lets_the_conflict_of_a_lost_race_through(
    repo: FakeContentReportRepository,
    content: FakeReportableContent,
) -> None:
    # TG-80 criteri 7: a second moderator read the report as pending, but the
    # stored one was resolved in between; the repository's compare-and-set raises
    # the 409 and the service must not swallow it nor turn it into a 500.
    pending = await _seed(repo, 0)

    class RacedRepository(FakeContentReportRepository):
        async def get(self, report_id: uuid.UUID) -> ContentReport | None:
            stale = await super().get(report_id)
            # Another moderator resolves it right after this read.
            self.reports[report_id] = pending.resolve(ReportStatus.reviewed)
            return stale

    raced = RacedRepository([pending])
    service = ReportService(
        raced, content, FakeReportRateLimiter(), retry_after_seconds=60
    )

    with pytest.raises(ConflictError) as exc:
        await service.resolve_report(pending.id, ReportStatus.dismissed, MODERATOR_ID)

    assert exc.value.code == REPORT_ALREADY_RESOLVED
    assert raced.reports[pending.id].status is ReportStatus.reviewed


# --- Llistat de la cua de revisió ---


async def test_list_reports_defaults_to_the_pending_ones(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    pending = await _seed(repo, 0)
    await _seed(repo, 1, status=ReportStatus.reviewed)
    await _seed(repo, 2, status=ReportStatus.dismissed)

    page = await service.list_reports()

    assert [r.id for r in page.reports] == [pending.id]
    assert page.next_cursor is None


async def test_list_reports_filters_by_status(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    await _seed(repo, 0)
    reviewed = await _seed(repo, 1, status=ReportStatus.reviewed)

    page = await service.list_reports(status=ReportStatus.reviewed)

    assert [r.id for r in page.reports] == [reviewed.id]


async def test_list_reports_filters_by_content_type(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    await _seed(repo, 0, content_type=ReportedContentType.post)
    outing = await _seed(repo, 1, content_type=ReportedContentType.outing)

    page = await service.list_reports(content_type=ReportedContentType.outing)

    assert [r.id for r in page.reports] == [outing.id]


async def test_list_reports_paginates_oldest_first_with_a_cursor(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    # Se sembren fora d'ordre: el llistat ordena per antiguitat, no per inserció.
    newest = await _seed(repo, 2)
    oldest = await _seed(repo, 0)
    middle = await _seed(repo, 1)

    page1 = await service.list_reports(limit=2)
    assert [r.id for r in page1.reports] == [oldest.id, middle.id]
    assert page1.next_cursor is not None

    page2 = await service.list_reports(cursor=page1.next_cursor, limit=2)
    assert [r.id for r in page2.reports] == [newest.id]
    assert page2.next_cursor is None


async def test_list_reports_limit_is_capped_at_50(
    service: ReportService, repo: FakeContentReportRepository
) -> None:
    for i in range(55):
        await _seed(repo, i)

    page = await service.list_reports(limit=1000)

    assert len(page.reports) == 50
    assert page.next_cursor is not None


@pytest.mark.parametrize("limit", [0, -5])
async def test_list_reports_limit_is_at_least_1(
    service: ReportService, repo: FakeContentReportRepository, limit: int
) -> None:
    for i in range(3):
        await _seed(repo, i)

    page = await service.list_reports(limit=limit)

    assert len(page.reports) == 1
    assert page.next_cursor is not None


async def test_list_reports_rejects_an_invalid_cursor(service: ReportService) -> None:
    with pytest.raises(ValidationError) as exc:
        await service.list_reports(cursor="cursor-corrupte-invalid")
    assert exc.value.code == "INVALID_CURSOR"
