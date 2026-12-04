"""Evaluation of a content (TG-101). Skeleton: names and signatures only."""

from enum import StrEnum

from pydantic import BaseModel


class Verdict(StrEnum):
    ALLOW = "todo-allow"
    FLAGGED = "todo-flagged"


class TextEvaluation(BaseModel):
    verdict: Verdict
    category: str | None
