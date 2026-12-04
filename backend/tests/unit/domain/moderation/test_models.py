"""Verdict of an evaluated text, TG-101 (task #514)."""

import pytest
from pydantic import ValidationError

from app.domain.moderation.models import TextEvaluation, Verdict


def test_tg101_the_verdicts_are_those_of_the_service() -> None:
    assert {verdict.name: verdict.value for verdict in Verdict} == {
        "ALLOW": "allow",
        "FLAGGED": "flagged",
    }


@pytest.mark.parametrize("category", ["spam", None])
def test_tg101_a_text_evaluation_keeps_its_verdict_and_category(
    category: str | None,
) -> None:
    evaluation = TextEvaluation(verdict=Verdict.FLAGGED, category=category)

    assert evaluation.verdict is Verdict.FLAGGED
    assert evaluation.category == category


def test_tg101_a_text_evaluation_is_immutable() -> None:
    evaluation = TextEvaluation(verdict=Verdict.FLAGGED, category="spam")

    with pytest.raises(ValidationError):
        evaluation.verdict = Verdict.ALLOW  # type: ignore[misc, unused-ignore]

    assert evaluation.verdict is Verdict.FLAGGED
