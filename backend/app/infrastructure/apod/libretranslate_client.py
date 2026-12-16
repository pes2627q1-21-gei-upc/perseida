"""Client of LibreTranslate, ``POST /translate`` (TG-869).

The texts of the APOD go in one request, as a list in ``q``; LibreTranslate
answers ``{"translatedText": [...]}`` in the same order. Neither the texts nor
the answer appear in error messages: only the kind of failure and the HTTP
status. The original exceptions are dropped (``from None``) because they may
quote them.
"""

import asyncio
from collections.abc import Sequence
from http import HTTPStatus

import httpx
from pydantic import BaseModel, Field, SecretStr
from pydantic import ValidationError as PydanticValidationError

from app.application.apod.errors import APOD_TRANSLATION_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.language import Language

TRANSLATE_PATH = "/translate"
# What the NASA writes the APOD in.
SOURCE_LANGUAGE = "en"


class _Answer(BaseModel):
    """Body of a 200 to a list in ``q``. The rest of the fields are ignored."""

    translated_text: list[str] = Field(alias="translatedText")


def _unavailable(reason: str) -> ExternalServiceError:
    return ExternalServiceError(
        APOD_TRANSLATION_UNAVAILABLE, f"Translation failed: {reason}"
    )


class LibreTranslateClient:
    """Implements ``ApodTranslator`` over LibreTranslate.

    ``timeout_seconds`` is the total deadline of a request. ``api_key`` is only
    needed by an instance that asks for one (the public ones); ours does not.
    """

    def __init__(
        self,
        http: httpx.AsyncClient,
        base_url: str,
        timeout_seconds: float,
        api_key: SecretStr | None = None,
    ) -> None:
        self._http = http
        self._url = base_url.rstrip("/") + TRANSLATE_PATH
        self._timeout_seconds = timeout_seconds
        self._api_key = api_key

    async def translate(self, texts: Sequence[str], target: Language) -> list[str]:
        body: dict[str, object] = {
            "q": list(texts),
            "source": SOURCE_LANGUAGE,
            "target": str(target),
            "format": "text",
        }
        if self._api_key is not None:
            body["api_key"] = self._api_key.get_secret_value()
        try:
            # The httpx timeout only limits each network operation, not the
            # whole request.
            async with asyncio.timeout(self._timeout_seconds):
                response = await self._http.post(
                    self._url, json=body, timeout=self._timeout_seconds
                )
        except (TimeoutError, httpx.HTTPError, httpx.InvalidURL) as exc:
            raise _unavailable(type(exc).__name__) from None
        if response.status_code != HTTPStatus.OK:
            raise _unavailable(f"answered {response.status_code}")
        try:
            translated = _Answer.model_validate_json(response.content).translated_text
        except PydanticValidationError:
            raise _unavailable("unusable body") from None
        if len(translated) != len(texts):
            raise _unavailable("answered the wrong count")
        return translated
