import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, field_validator

from app.domain.reports.errors import (
    INVALID_REPORT_RESOLUTION,
    REPORT_ALREADY_RESOLVED,
    REPORT_DETAILS_MAX_LENGTH,
    REPORT_DETAILS_TOO_LONG,
    REPORT_EXCERPT_MAX_LENGTH,
)
from app.domain.shared.errors import ConflictError, ValidationError
from app.domain.shared.text import clean_user_text, has_visible_text


class ReportedContentType(StrEnum):
    """Kinds of user content that can be reported (events are not reportable)."""

    chat_message = "chat_message"
    direct_message = "direct_message"
    outing = "outing"
    post = "post"


class ReportReason(StrEnum):
    """Why the reporter flags the content."""

    spam = "spam"
    harassment = "harassment"
    offensive = "offensive"
    other = "other"


class ReportStatus(StrEnum):
    """Review state of a report: ``pending`` until a moderator resolves it."""

    pending = "pending"
    reviewed = "reviewed"
    dismissed = "dismissed"


class ReportedContent(BaseModel):
    """What the reports need to know about a reported content.

    ``excerpt`` is a snapshot of its text: the moderator can still see what was
    reported if the author edits or deletes it afterwards.
    """

    model_config = ConfigDict(frozen=True)

    author_id: uuid.UUID
    excerpt: str
    # Where its image is stored, relative to the media root (a post may have one).
    image_path: str | None = None


class ContentReport(BaseModel):
    """A user's report of a content, kept until a moderator resolves it."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    reporter_id: uuid.UUID
    content_type: ReportedContentType
    content_id: uuid.UUID
    reason: ReportReason
    details: str | None = None
    content_excerpt: str
    content_image_path: str | None = None
    status: ReportStatus = ReportStatus.pending
    created_at: AwareDatetime

    @field_validator("details")
    @classmethod
    def _validate_details(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = clean_user_text(value)
        if not has_visible_text(cleaned):
            return None
        if len(cleaned) > REPORT_DETAILS_MAX_LENGTH:
            raise ValidationError(
                REPORT_DETAILS_TOO_LONG,
                f"Report details must have at most {REPORT_DETAILS_MAX_LENGTH} "
                "characters",
            )
        return cleaned

    @field_validator("content_excerpt")
    @classmethod
    def _clean_excerpt(cls, value: str) -> str:
        # A snapshot, not user input to reject: it is cut instead of failing.
        return clean_user_text(value)[:REPORT_EXCERPT_MAX_LENGTH].strip()

    @classmethod
    def create(
        cls,
        *,
        reporter_id: uuid.UUID,
        content_type: ReportedContentType,
        content_id: uuid.UUID,
        reason: ReportReason,
        content_excerpt: str,
        content_image_path: str | None = None,
        details: str | None = None,
        id: uuid.UUID | None = None,
        now: AwareDatetime | None = None,
    ) -> Self:
        """Create a pending report with a generated UUIDv7 and UTC timestamp."""
        return cls(
            id=id or uuid.uuid7(),
            reporter_id=reporter_id,
            content_type=content_type,
            content_id=content_id,
            reason=reason,
            details=details,
            content_excerpt=content_excerpt,
            content_image_path=content_image_path,
            created_at=now or datetime.now(UTC),
        )

    def resolve(self, status: ReportStatus) -> Self:
        """Return a copy resolved as ``reviewed`` or ``dismissed``.

        Raises:
            ValidationError: if ``status`` is ``pending``.
            ConflictError: if the report is already resolved.
        """
        if status is ReportStatus.pending:
            raise ValidationError(
                INVALID_REPORT_RESOLUTION,
                "A report can only be resolved as reviewed or dismissed",
            )
        if self.status is not ReportStatus.pending:
            raise ConflictError(REPORT_ALREADY_RESOLVED, "Report is already resolved")
        return self.model_copy(update={"status": status})

    @property
    def hides_content(self) -> bool:
        """Whether the reported content is hidden: a moderator reviewed the report
        and agreed with it (TG-740). A dismissed report leaves it visible."""
        return self.status is ReportStatus.reviewed


class ReportCursor(BaseModel):
    """Exclusive position cursor for pagination, ordered by created_at asc, id asc."""

    model_config = ConfigDict(frozen=True)

    created_at: AwareDatetime
    id: uuid.UUID


class ReportRepositoryPage(BaseModel):
    """A paginated page of reports."""

    model_config = ConfigDict(frozen=True)

    reports: list[ContentReport]
    next_cursor: ReportCursor | None = None
