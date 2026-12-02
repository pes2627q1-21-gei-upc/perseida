"""HTTP bodies of the moderation service (TG-101). Skeleton: no constraints yet."""

from typing import Literal

from pydantic import BaseModel

Verdict = Literal["allow", "flagged"]


class TextRequest(BaseModel):
    text: str


class TextResult(BaseModel):
    verdict: Verdict
    category: str | None


class ImageResult(BaseModel):
    verdict: Verdict
    score: float
