"""Port of the content evaluator (TG-101)."""

from typing import Protocol

from app.domain.moderation.models import TextEvaluation


class ContentEvaluator(Protocol):
    async def evaluate_text(self, text: str) -> TextEvaluation: ...
