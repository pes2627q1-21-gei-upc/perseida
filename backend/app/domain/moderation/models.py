"""Evaluation of a content by the moderation service (TG-101)."""

import uuid
from enum import StrEnum

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from app.domain.shared.moderation import Verdict as Verdict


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


class ContentKind(StrEnum):
    """Kind of content that waits in the moderation queue."""

    CHAT_MESSAGE = "chat_message"
    DIRECT_MESSAGE = "direct_message"
    POST = "post"


class QueueItem(BaseModel):
    """One content version waiting to be moderated. It carries no text: the worker
    reads it from the content table."""

    model_config = ConfigDict(frozen=True)

    id: int
    kind: ContentKind
    content_id: uuid.UUID
    version: int = Field(ge=1)
    attempts: int = Field(ge=0)
    next_attempt_at: AwareDatetime
