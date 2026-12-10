import uuid
from datetime import UTC, datetime

import pytest

from app.domain.reports.errors import (
    INVALID_REPORT_RESOLUTION,
    REPORT_ALREADY_RESOLVED,
    REPORT_DETAILS_MAX_LENGTH,
    REPORT_DETAILS_TOO_LONG,
    REPORT_EXCERPT_MAX_LENGTH,
)
from app.domain.reports.models import (
    ContentReport,
    ReportedContentType,
    ReportReason,
    ReportStatus,
)
from app.domain.shared.errors import ConflictError, ValidationError

REPORTER_ID = uuid.uuid7()
CONTENT_ID = uuid.uuid7()
NOW = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)


def _report(
    *,
    details: str | None = None,
    content_excerpt: str = "Text denunciat",
    status: ReportStatus = ReportStatus.pending,
) -> ContentReport:
    report = ContentReport.create(
        reporter_id=REPORTER_ID,
        content_type=ReportedContentType.post,
        content_id=CONTENT_ID,
        reason=ReportReason.spam,
        details=details,
        content_excerpt=content_excerpt,
    )
    return report.model_copy(update={"status": status})


# --- Creació (TG-80: denunciar contingut) ---


def test_tg741_a_report_keeps_the_image_path_of_the_content() -> None:
    report = ContentReport.create(
        reporter_id=REPORTER_ID,
        content_type=ReportedContentType.post,
        content_id=CONTENT_ID,
        reason=ReportReason.spam,
        content_excerpt="Foto",
        content_image_path="posts/abc.jpg",
    )
    assert report.content_image_path == "posts/abc.jpg"


def test_tg741_a_report_without_image_has_no_image_path() -> None:
    assert _report().content_image_path is None


def test_create_leaves_the_report_pending_with_all_the_data() -> None:
    report = ContentReport.create(
        reporter_id=REPORTER_ID,
        content_type=ReportedContentType.chat_message,
        content_id=CONTENT_ID,
        reason=ReportReason.harassment,
        details="M'insulta cada dia",
        content_excerpt="Ets un inútil",
        now=NOW,
    )

    assert report.reporter_id == REPORTER_ID
    assert report.content_type is ReportedContentType.chat_message
    assert report.content_id == CONTENT_ID
    assert report.reason is ReportReason.harassment
    assert report.details == "M'insulta cada dia"
    assert report.content_excerpt == "Ets un inútil"
    assert report.status is ReportStatus.pending
    assert report.created_at == NOW


def test_create_generates_a_uuid_v7_and_a_utc_timestamp() -> None:
    before = datetime.now(UTC)
    report = _report()
    after = datetime.now(UTC)

    assert report.id.version == 7
    assert report.created_at.utcoffset() == UTC.utcoffset(None)
    assert before <= report.created_at <= after


def test_create_keeps_a_given_id() -> None:
    given = uuid.uuid7()
    report = ContentReport.create(
        reporter_id=REPORTER_ID,
        content_type=ReportedContentType.outing,
        content_id=CONTENT_ID,
        reason=ReportReason.other,
        content_excerpt="x",
        id=given,
    )
    assert report.id == given


def test_details_default_to_none() -> None:
    assert _report().details is None


# --- Extracte del contingut: es talla, no falla ---


def test_excerpt_is_cut_to_the_maximum_length() -> None:
    report = _report(content_excerpt="a" * (REPORT_EXCERPT_MAX_LENGTH + 100))
    assert report.content_excerpt == "a" * REPORT_EXCERPT_MAX_LENGTH


def test_excerpt_of_exactly_the_maximum_length_is_not_cut() -> None:
    text = "b" * REPORT_EXCERPT_MAX_LENGTH
    assert _report(content_excerpt=text).content_excerpt == text


def test_excerpt_is_cleaned_of_control_characters_and_blanks() -> None:
    report = _report(content_excerpt="  Hola\x00 món\x07  ")
    assert report.content_excerpt == "Hola món"


# --- Detalls ---


@pytest.mark.parametrize("blank", ["", "   ", "\n\t "])
def test_blank_details_become_none(blank: str) -> None:
    assert _report(details=blank).details is None


def test_details_are_stripped() -> None:
    assert _report(details="  Insults repetits \n").details == "Insults repetits"


def test_details_of_exactly_the_maximum_length_are_accepted() -> None:
    text = "d" * REPORT_DETAILS_MAX_LENGTH
    assert _report(details=text).details == text


def test_details_over_the_maximum_length_are_rejected() -> None:
    with pytest.raises(ValidationError) as exc:
        _report(details="d" * (REPORT_DETAILS_MAX_LENGTH + 1))
    assert exc.value.code == REPORT_DETAILS_TOO_LONG


# --- Resolució (TG-80: cua de revisió) ---


@pytest.mark.parametrize("target", [ReportStatus.reviewed, ReportStatus.dismissed])
def test_resolve_moves_a_pending_report_to_the_target_status(
    target: ReportStatus,
) -> None:
    report = _report()

    resolved = report.resolve(target)

    assert resolved.status is target
    assert resolved.id == report.id
    assert resolved.created_at == report.created_at
    assert resolved.content_excerpt == report.content_excerpt


def test_resolve_does_not_mutate_the_original() -> None:
    report = _report()

    report.resolve(ReportStatus.reviewed)

    assert report.status is ReportStatus.pending


def test_resolve_to_pending_is_an_invalid_resolution() -> None:
    with pytest.raises(ValidationError) as exc:
        _report().resolve(ReportStatus.pending)
    assert exc.value.code == INVALID_REPORT_RESOLUTION


def test_resolve_to_pending_is_checked_before_the_current_status() -> None:
    # Destí `pending` és invàlid encara que la denúncia ja estigui resolta.
    with pytest.raises(ValidationError) as exc:
        _report(status=ReportStatus.reviewed).resolve(ReportStatus.pending)
    assert exc.value.code == INVALID_REPORT_RESOLUTION


@pytest.mark.parametrize(
    ("current", "target"),
    [
        (ReportStatus.reviewed, ReportStatus.dismissed),
        (ReportStatus.dismissed, ReportStatus.reviewed),
        (ReportStatus.reviewed, ReportStatus.reviewed),
    ],
)
def test_resolve_an_already_resolved_report_is_a_conflict(
    current: ReportStatus, target: ReportStatus
) -> None:
    with pytest.raises(ConflictError) as exc:
        _report(status=current).resolve(target)
    assert exc.value.code == REPORT_ALREADY_RESOLVED


# --- Tipus de contingut denunciable ---


def test_reported_content_type_has_the_four_reportable_types() -> None:
    assert {t.value for t in ReportedContentType} == {
        "chat_message",
        "direct_message",
        "outing",
        "post",
    }


def test_events_are_not_reportable() -> None:
    assert "event" not in {t.value for t in ReportedContentType}
    with pytest.raises(ValueError):
        ReportedContentType("event")


@pytest.mark.parametrize(
    ("status", "hides"),
    [
        (ReportStatus.pending, False),
        (ReportStatus.reviewed, True),
        (ReportStatus.dismissed, False),
    ],
)
def test_tg740_only_a_reviewed_report_hides_the_content(
    status: ReportStatus, hides: bool
) -> None:
    report = _report(status=status)

    assert report.hides_content is hides
