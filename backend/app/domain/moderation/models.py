"""Evaluation of a content by the moderation service (TG-101)."""

from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field


class Verdict(StrEnum):
    ALLOW = "allow"
    # Not a rejection: the content goes to human review (TG-81).
    FLAGGED = "flagged"


class TextEvaluation(BaseModel):
    """Verdict of a text; ``category`` may be None also when it is flagged."""

    model_config = ConfigDict(frozen=True)

    verdict: Verdict
    category: str | None


class ImageEvaluation(BaseModel):
    """Verdict of an image and the score given by the service, from 0 to 1."""

    model_config = ConfigDict(frozen=True)

    verdict: Verdict
    score: float = Field(ge=0, le=1, allow_inf_nan=False)
