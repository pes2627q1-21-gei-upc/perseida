"""Evaluation of a content by the moderation service (TG-101)."""

import uuid
from datetime import timedelta
from enum import StrEnum

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.domain.shared.moderation import ModerationStatus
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
    # A 24-hour story: an image with no text (TG-68).
    STORY = "story"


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


class ModerationTarget(BaseModel):
    """What the worker evaluates of a queued content: its text and, for a post, the
    path of its image (TG-96), relative to the media root. A story has an image and
    no text (TG-68); there is always one of the two."""

    model_config = ConfigDict(frozen=True)

    text: str | None = None
    image_path: str | None = None

    @model_validator(mode="after")
    def _has_something_to_evaluate(self) -> ModerationTarget:
        if self.text is None and self.image_path is None:
            raise ValueError("A moderation target needs a text or an image")
        return self


RETRY_BASE_DELAY = timedelta(seconds=5)
RETRY_MAX_DELAY = timedelta(minutes=5)
# Attempts (any failure) from which an unexpected failure sends the item to
# human review (TG-81).
UNEXPECTED_FAILURE_LIMIT = 10
# From this many failed attempts on, the doubled delay is past the cap.
_CAPPED_FROM_ATTEMPTS = 6


def retry_delay(attempts: int) -> timedelta:
    """Wait before the next try of an item that failed ``attempts`` times: it
    doubles from 5 s up to 5 min. There is no limit of attempts (TG-81)."""
    if attempts >= _CAPPED_FROM_ATTEMPTS:
        return RETRY_MAX_DELAY
    return min(RETRY_BASE_DELAY * (1 << attempts), RETRY_MAX_DELAY)


class ContentOutcome(BaseModel):
    """Who wrote a piece of content and where its moderation stands (TG-81)."""

    model_config = ConfigDict(frozen=True)

    author_id: uuid.UUID
    status: ModerationStatus
