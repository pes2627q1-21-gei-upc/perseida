"""HTTP client of the moderation service, ``POST /evaluate/{text,image}`` (TG-101).

Contract: vault ``arquitectura/components/moderation.md``. Neither the content
nor the answer appears in error messages: only the kind of failure and the HTTP
status. The original exceptions are dropped (``from None``) because they may
quote them.
"""

import asyncio
from http import HTTPStatus
from typing import Any

import httpx
from pydantic import BaseModel, Field
from pydantic import ValidationError as PydanticValidationError

from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import ImageEvaluation, TextEvaluation, Verdict
from app.domain.shared.errors import ValidationError

TEXT_PATH = "/evaluate/text"
IMAGE_PATH = "/evaluate/image"
# The service does not accept the content: unreadable, too large or invalid.
_REJECTED_STATUSES = frozenset(
    {
        HTTPStatus.BAD_REQUEST,
        HTTPStatus.CONTENT_TOO_LARGE,
        HTTPStatus.UNPROCESSABLE_CONTENT,
    }
)


class _TextAnswer(BaseModel):
    """Body of a 200. Both fields are required; the rest are ignored."""

    verdict: Verdict
    category: str | None


class _ImageAnswer(BaseModel):
    """Body of a 200. Both fields are required; the rest are ignored."""

    verdict: Verdict
    # Strict: neither a boolean nor a numeric string is a score. The range is
    # checked by ``ImageEvaluation``.
    score: float = Field(strict=True)


def build_moderation_http(
    transport: httpx.AsyncBaseTransport | None = None,
) -> httpx.AsyncClient:
    """Client for the internal service: the content must not go through the
    proxies of the environment nor follow a redirect elsewhere. ``transport`` is
    the one of the E2E mode (TG-361), which blocks every external call."""
    return httpx.AsyncClient(
        trust_env=False, follow_redirects=False, transport=transport
    )


class HttpContentEvaluator:
    """Implements ``ContentEvaluator`` over the moderation service.

    Each instance sends one request at a time, text and image alike; the others
    wait for their turn without limit. ``timeout_seconds`` is the total deadline
    of a request once it has the turn.
    """

    def __init__(
        self, http: httpx.AsyncClient, base_url: str, timeout_seconds: float
    ) -> None:
        self._http = http
        self._base_url = base_url.rstrip("/")
        self._timeout_seconds = timeout_seconds
        self._turn = asyncio.Lock()

    async def evaluate_text(self, text: str) -> TextEvaluation:
        try:
            # A lone surrogate cannot travel as UTF-8 JSON.
            text.encode()
        except UnicodeEncodeError as exc:
            raise ValidationError(
                MODERATION_REJECTED_INPUT, f"Moderation failed: {type(exc).__name__}"
            ) from None
        body = await self._post(TEXT_PATH, json={"text": text})
        try:
            answer = _TextAnswer.model_validate_json(body)
        except PydanticValidationError:
            raise ExternalServiceError(
                MODERATION_UNAVAILABLE, "Moderation answered an unusable body"
            ) from None
        return TextEvaluation(verdict=answer.verdict, category=answer.category)

    async def evaluate_image(self, image: bytes) -> ImageEvaluation:
        body = await self._post(IMAGE_PATH, content=image)
        try:
            answer = _ImageAnswer.model_validate_json(body)
            return ImageEvaluation(verdict=answer.verdict, score=answer.score)
        except PydanticValidationError:
            raise ExternalServiceError(
                MODERATION_UNAVAILABLE, "Moderation answered an unusable body"
            ) from None

    async def _post(self, path: str, **content: Any) -> bytes:
        """The body of the 200 answered to ``content``, or the port's error."""
        try:
            # The deadline starts once the turn is taken. The httpx timeout only
            # limits each network operation, not the whole request.
            async with self._turn, asyncio.timeout(self._timeout_seconds):
                response = await self._http.post(
                    self._base_url + path,
                    timeout=self._timeout_seconds,
                    follow_redirects=False,
                    **content,
                )
        except (TimeoutError, httpx.HTTPError, httpx.InvalidURL) as exc:
            # InvalidURL does not inherit from HTTPError (TG-352).
            raise ExternalServiceError(
                MODERATION_UNAVAILABLE, f"Moderation failed: {type(exc).__name__}"
            ) from None
        status = response.status_code
        if status in _REJECTED_STATUSES:
            raise ValidationError(
                MODERATION_REJECTED_INPUT, f"Moderation answered {status}"
            )
        if status != HTTPStatus.OK:
            raise ExternalServiceError(
                MODERATION_UNAVAILABLE, f"Moderation answered {status}"
            )
        return response.content
