from datetime import date

import pytest

from app.application.apod.apod_service import TRANSLATION_TTL_SECONDS, ApodService
from app.application.shared.errors import ExternalServiceError
from app.domain.shared.errors import ValidationError
from app.domain.shared.language import Language
from tests.factories.apod import make_apod
from tests.fakes.apod import FakeApodProvider, FakeApodTranslator
from tests.fakes.cache import FakeCache

TODAY = date(2026, 10, 14)
PAST = date(2026, 10, 1)


def make_service(
    failure: Exception | None = None,
) -> tuple[ApodService, FakeApodProvider]:
    provider = FakeApodProvider(
        [make_apod(TODAY), make_apod(PAST)], today=TODAY, failure=failure
    )
    return ApodService(provider, today=lambda: TODAY), provider


async def test_without_a_date_it_returns_todays_apod() -> None:
    service, provider = make_service()

    apod = await service.get_apod()

    assert apod.apod_date == TODAY
    assert provider.requested == [None]


async def test_with_a_past_date_it_returns_that_apod() -> None:
    service, provider = make_service()

    apod = await service.get_apod(PAST)

    assert apod.apod_date == PAST
    assert provider.requested == [PAST]


async def test_todays_date_is_accepted() -> None:
    service, _ = make_service()

    assert (await service.get_apod(TODAY)).apod_date == TODAY


async def test_a_future_date_is_rejected_without_calling_the_provider() -> None:
    service, provider = make_service()

    with pytest.raises(ValidationError) as error:
        await service.get_apod(date(2026, 10, 15))

    assert error.value.code == "APOD_DATE_IN_FUTURE"
    assert provider.requested == []


async def test_a_date_before_the_first_apod_is_rejected_without_calling() -> None:
    service, provider = make_service()

    with pytest.raises(ValidationError) as error:
        await service.get_apod(date(1995, 6, 15))

    assert error.value.code == "APOD_DATE_BEFORE_START"
    assert provider.requested == []


@pytest.mark.parametrize("day", [None, PAST])
async def test_provider_failures_are_propagated(day: date | None) -> None:
    failure = ExternalServiceError("APOD_UNAVAILABLE", "nasa down")
    service, _ = make_service(failure)

    with pytest.raises(ExternalServiceError) as error:
        await service.get_apod(day)

    assert error.value is failure


async def test_the_default_clock_is_the_current_utc_date() -> None:
    provider = FakeApodProvider([make_apod(PAST)], today=PAST)

    apod = await ApodService(provider).get_apod(PAST)

    assert apod.apod_date == PAST


# --- TG-869: the title and the explanation in the language of the app ---------


def translated_service(
    translator: FakeApodTranslator | None = None,
) -> tuple[ApodService, FakeApodTranslator, FakeCache]:
    translator = translator or FakeApodTranslator()
    cache = FakeCache()
    provider = FakeApodProvider([make_apod(TODAY), make_apod(PAST)], today=TODAY)
    service = ApodService(
        provider, today=lambda: TODAY, translator=translator, cache=cache
    )
    return service, translator, cache


@pytest.mark.parametrize("language", [None, Language.EN])
async def test_tg869_without_a_language_or_in_english_it_is_the_nasa_text(
    language: Language | None,
) -> None:
    service, translator, cache = translated_service()

    apod = await service.get_apod(language=language)

    assert apod == make_apod(TODAY)
    assert translator.calls == []
    assert cache.values == {}


@pytest.mark.parametrize("language", [Language.CA, Language.ES])
async def test_tg869_the_title_and_the_explanation_come_in_the_language(
    language: Language,
) -> None:
    service, translator, _ = translated_service()
    original = make_apod(TODAY)

    apod = await service.get_apod(language=language)

    assert apod.title == f"[{language}] {original.title}"
    assert apod.explanation == f"[{language}] {original.explanation}"
    # The rest is the NASA's: date, media and authorship are not translated.
    assert apod.model_dump(exclude={"title", "explanation"}) == original.model_dump(
        exclude={"title", "explanation"}
    )
    assert translator.calls == [([original.title, original.explanation], language)]


async def test_tg869_a_translation_is_cached_and_not_asked_again() -> None:
    service, translator, cache = translated_service()

    first = await service.get_apod(language=Language.ES)
    second = await service.get_apod(language=Language.ES)

    assert second == first
    assert len(translator.calls) == 1
    assert cache.ttls == {"apod:2026-10-14:es": TRANSLATION_TTL_SECONDS}


async def test_tg869_each_language_and_each_date_has_its_own_translation() -> None:
    service, translator, cache = translated_service()

    await service.get_apod(language=Language.ES)
    await service.get_apod(language=Language.CA)
    await service.get_apod(PAST, language=Language.ES)

    assert [target for _, target in translator.calls] == [
        Language.ES,
        Language.CA,
        Language.ES,
    ]
    assert set(cache.values) == {
        "apod:2026-10-14:es",
        "apod:2026-10-14:ca",
        "apod:2026-10-01:es",
    }


@pytest.mark.parametrize(
    "translator",
    [
        FakeApodTranslator(failure=ExternalServiceError("X", "down")),
        # One text for two: not a translation of this APOD.
        FakeApodTranslator(answer=["solo el título"]),
    ],
    ids=["unavailable", "wrong-count"],
)
async def test_tg869_without_a_translation_it_is_the_nasa_text_and_nothing_cached(
    translator: FakeApodTranslator,
) -> None:
    service, _, cache = translated_service(translator)

    apod = await service.get_apod(language=Language.ES)

    assert apod == make_apod(TODAY)
    assert cache.values == {}


async def test_tg869_without_a_translator_it_is_the_nasa_text() -> None:
    provider = FakeApodProvider([make_apod(TODAY)], today=TODAY)
    service = ApodService(provider, today=lambda: TODAY)

    assert await service.get_apod(language=Language.CA) == make_apod(TODAY)
