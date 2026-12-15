"""LibreTranslateClient against a simulated LibreTranslate (respx), TG-869.

Contract: ``POST /translate`` of LibreTranslate with a list in ``q``; it answers
``{"translatedText": [...]}`` in the same order. Neither the texts nor the answer
appear in error messages.
"""

import asyncio
import json
from collections.abc import AsyncIterator

import httpx
import pytest
import respx
from pydantic import SecretStr

from app.application.apod.errors import APOD_TRANSLATION_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.language import Language
from app.infrastructure.apod.libretranslate_client import LibreTranslateClient

BASE_URL = "http://libretranslate.test:5000"
TRANSLATE_URL = f"{BASE_URL}/translate"
TEXTS = ["The Orion Nebula", "A stellar nursery about 1,300 light-years away."]
TRANSLATED = ["La nebulosa d'Orió", "Un viver d'estels a uns 1.300 anys llum."]


@pytest.fixture
async def http() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient() as client:
        yield client


def client(
    http: httpx.AsyncClient, api_key: str | None = None, timeout: float = 1.0
) -> LibreTranslateClient:
    key = None if api_key is None else SecretStr(api_key)
    # A trailing slash in the setting does not double the one of the path.
    return LibreTranslateClient(http, f"{BASE_URL}/", timeout, key)


@respx.mock
async def test_tg869_sends_the_texts_from_english_and_returns_them_in_order(
    http: httpx.AsyncClient,
) -> None:
    route = respx.post(TRANSLATE_URL).respond(json={"translatedText": TRANSLATED})

    translated = await client(http).translate(TEXTS, Language.CA)

    assert translated == TRANSLATED
    assert json.loads(route.calls.last.request.content) == {
        "q": TEXTS,
        "source": "en",
        "target": "ca",
        "format": "text",
    }


@respx.mock
async def test_tg869_the_api_key_travels_only_when_there_is_one(
    http: httpx.AsyncClient,
) -> None:
    route = respx.post(TRANSLATE_URL).respond(json={"translatedText": TRANSLATED})

    await client(http, api_key="lt-key").translate(TEXTS, Language.ES)

    assert json.loads(route.calls.last.request.content)["api_key"] == "lt-key"


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(500),
        httpx.Response(429),
        httpx.Response(200, json={"translatedText": "una sola cadena"}),
        httpx.Response(200, json={"translatedText": [TRANSLATED[0]]}),
        httpx.Response(200, json={"error": "nope"}),
        httpx.Response(200, content=b"no es json"),
    ],
    ids=["500", "429", "not-a-list", "wrong-count", "no-text", "not-json"],
)
@respx.mock
async def test_tg869_an_unusable_answer_is_the_translation_unavailable(
    http: httpx.AsyncClient, answer: httpx.Response
) -> None:
    respx.post(TRANSLATE_URL).mock(return_value=answer)

    with pytest.raises(ExternalServiceError) as error:
        await client(http).translate(TEXTS, Language.ES)

    assert error.value.code == APOD_TRANSLATION_UNAVAILABLE
    for text in TEXTS + TRANSLATED:
        assert text not in str(error.value)


@respx.mock
async def test_tg869_an_unreachable_service_is_the_translation_unavailable(
    http: httpx.AsyncClient,
) -> None:
    respx.post(TRANSLATE_URL).mock(side_effect=httpx.ConnectError("refused"))

    with pytest.raises(ExternalServiceError) as error:
        await client(http).translate(TEXTS, Language.ES)

    assert error.value.code == APOD_TRANSLATION_UNAVAILABLE


@respx.mock
async def test_tg869_a_slow_service_is_cut_at_the_deadline(
    http: httpx.AsyncClient,
) -> None:
    async def slow(_: httpx.Request) -> httpx.Response:
        await asyncio.sleep(1)
        return httpx.Response(200, json={"translatedText": TRANSLATED})

    respx.post(TRANSLATE_URL).mock(side_effect=slow)

    with pytest.raises(ExternalServiceError) as error:
        await client(http, timeout=0.05).translate(TEXTS, Language.ES)

    assert error.value.code == APOD_TRANSLATION_UNAVAILABLE
