from enum import StrEnum

from app.domain.shared.errors import ConflictError

# ConflictError (409): the content is not in review, or the review is of another
# version (TG-812).
MODERATION_REVIEW_CONFLICT = "MODERATION_REVIEW_CONFLICT"


class Verdict(StrEnum):
    ALLOW = "allow"
    # Not a rejection: the content goes to human review (TG-81).
    FLAGGED = "flagged"


class ReviewDecision(StrEnum):
    """What a moderator decides about content in review (TG-812)."""

    APPROVE = "approve"
    REJECT = "reject"


class ModerationStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    IN_REVIEW = "in_review"
    # Final: decided by a person after a review (TG-812).
    REJECTED = "rejected"

    def after(self, verdict: Verdict) -> ModerationStatus:
        """Status once ``verdict`` arrives; only pending content is resolved."""
        if self is not ModerationStatus.PENDING:
            return self
        if verdict is Verdict.ALLOW:
            return ModerationStatus.APPROVED
        return ModerationStatus.IN_REVIEW

    def reviewed(self, decision: ReviewDecision) -> ModerationStatus:
        """Status once a moderator decides; only content in review can be decided."""
        if self is not ModerationStatus.IN_REVIEW:
            raise ConflictError(
                MODERATION_REVIEW_CONFLICT, "Only content in review can be reviewed"
            )
        if decision is ReviewDecision.APPROVE:
            return ModerationStatus.APPROVED
        return ModerationStatus.REJECTED
