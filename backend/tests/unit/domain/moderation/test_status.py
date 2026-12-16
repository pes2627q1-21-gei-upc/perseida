"""Moderation status of a user's content, TG-81 (task #707) and TG-812 (task #844)."""

import pytest

# The module is imported, not the names: while they are missing, each test fails on
# its own instead of breaking the collection.
from app.domain.shared import moderation
from app.domain.shared.errors import ConflictError
from app.domain.shared.moderation import Verdict


def _status(value: str) -> moderation.ModerationStatus:
    return moderation.ModerationStatus(value)


def _decision(value: str) -> moderation.ReviewDecision:
    return moderation.ReviewDecision(value)


def test_tg812_c4_the_statuses_are_pending_approved_in_review_and_rejected() -> None:
    # TG-812 criteri 4: una persona pot rebutjar el contingut en revisio (substitueix
    # el test de TG-81 que deia que no hi havia estat rejected)
    assert {status.name: status.value for status in moderation.ModerationStatus} == {
        "PENDING": "pending",
        "APPROVED": "approved",
        "IN_REVIEW": "in_review",
        "REJECTED": "rejected",
    }


def test_tg812_c4_the_review_decisions_are_approve_and_reject() -> None:
    assert {
        decision.name: decision.value for decision in moderation.ReviewDecision
    } == {
        "APPROVE": "approve",
        "REJECT": "reject",
    }


def test_tg812_c4_a_review_decision_is_a_string_enum() -> None:
    assert moderation.ReviewDecision("approve") == "approve"
    assert moderation.ReviewDecision("reject") == "reject"
    assert isinstance(moderation.ReviewDecision.APPROVE, str)


# --- reviewed: taula completa de transicions (criteris 4, 5 i 6) ---


@pytest.mark.parametrize(
    ("decision", "expected"),
    [("approve", "approved"), ("reject", "rejected")],
)
def test_tg812_c4_a_review_resolves_content_in_review(
    decision: str, expected: str
) -> None:
    result = _status("in_review").reviewed(_decision(decision))

    assert result is _status(expected)


@pytest.mark.parametrize("decision", ["approve", "reject"])
@pytest.mark.parametrize("status", ["pending", "approved", "rejected"])
def test_tg812_c4_only_content_in_review_can_be_reviewed(
    status: str, decision: str
) -> None:
    with pytest.raises(ConflictError) as error:
        _status(status).reviewed(_decision(decision))

    assert error.value.code == "MODERATION_REVIEW_CONFLICT"


# --- after: un veredicte automatic no reobre el contingut rebutjat ---


@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg812_c4_a_verdict_leaves_rejected_content_rejected(verdict: Verdict) -> None:
    assert _status("rejected").after(verdict) is _status("rejected")
