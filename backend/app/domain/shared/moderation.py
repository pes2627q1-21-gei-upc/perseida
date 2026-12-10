from enum import StrEnum

# Code of the error raised when the moderator refuses a text; shared by the chat of
# the events and the direct chat.
CHAT_MESSAGE_REJECTED = "CHAT_MESSAGE_REJECTED"


class Verdict(StrEnum):
    ALLOW = "allow"
    # Not a rejection: the content goes to human review (TG-81).
    FLAGGED = "flagged"


class ModerationStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    IN_REVIEW = "in_review"

    def after(self, verdict: Verdict) -> ModerationStatus:
        """Status once ``verdict`` arrives; only pending content is resolved."""
        if self is not ModerationStatus.PENDING:
            return self
        if verdict is Verdict.ALLOW:
            return ModerationStatus.APPROVED
        return ModerationStatus.IN_REVIEW
