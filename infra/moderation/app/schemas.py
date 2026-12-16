"""HTTP bodies of the moderation service (TG-101)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Verdict = Literal["allow", "flagged"]

TEXT_MAX_LENGTH = 1000
# Room for 1000 characters escaped as surrogate pairs (12 bytes each).
TEXT_BODY_MAX_BYTES = 16384


class TextRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    # The text is evaluated as received: it is never trimmed.
    text: str = Field(max_length=TEXT_MAX_LENGTH)

    @field_validator("text")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("text is blank")
        return value


class TextResult(BaseModel):
    verdict: Verdict
    category: str | None


class ImageResult(BaseModel):
    verdict: Verdict
    score: float
