"""Port of the content evaluator (TG-101)."""

from typing import Protocol

from app.domain.moderation.models import TextEvaluation


class ContentEvaluator(Protocol):
    async def evaluate_text(self, text: str) -> TextEvaluation:
        """Evaluate ``text``, sent as received (its length is not checked here).

        A failure is never turned into an ``allow``.

        Raises:
            ValidationError: code MODERATION_REJECTED_INPUT if the content is
                not accepted for evaluation.
            ExternalServiceError: code MODERATION_UNAVAILABLE if no usable
                verdict could be obtained.
        """
        ...
