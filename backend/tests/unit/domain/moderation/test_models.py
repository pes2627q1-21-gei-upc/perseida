"""Verdict of an evaluated text, TG-101 (task #514)."""

import pytest
from pydantic import ValidationError

from app.domain.moderation.models import ImageEvaluation, TextEvaluation, Verdict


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


@pytest.mark.parametrize("score", [0.0, 0.5, 1.0])
def test_tg101_an_image_evaluation_keeps_its_verdict_and_score(score: float) -> None:
    evaluation = ImageEvaluation(verdict=Verdict.FLAGGED, score=score)

    assert evaluation.verdict is Verdict.FLAGGED
    assert evaluation.score == score


@pytest.mark.parametrize(
    "score",
    [-0.001, 1.001, float("nan"), float("inf"), float("-inf")],
    ids=["below", "above", "nan", "inf", "minus-inf"],
)
def test_tg101_an_image_evaluation_rejects_a_score_outside_the_unit_range(
    score: float,
) -> None:
    with pytest.raises(ValidationError):
        ImageEvaluation(verdict=Verdict.ALLOW, score=score)


def test_tg101_an_image_evaluation_is_immutable() -> None:
    evaluation = ImageEvaluation(verdict=Verdict.FLAGGED, score=0.9)

    with pytest.raises(ValidationError):
        evaluation.score = 0.1  # type: ignore[misc, unused-ignore]

    assert evaluation.score == 0.9
