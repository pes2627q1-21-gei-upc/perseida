"""Moderation status of a user's content, TG-81 (task #707)."""

# The module is imported, not the name: while it is missing, each test fails on
# its own instead of breaking the collection.
from app.domain.shared import moderation


def test_tg81_the_statuses_are_pending_approved_and_in_review() -> None:
    # TG-81 criteris 3-5: no hi ha estat rejected
    assert {status.name: status.value for status in moderation.ModerationStatus} == {
        "PENDING": "pending",
        "APPROVED": "approved",
        "IN_REVIEW": "in_review",
    }
