import logging
from collections.abc import Callable
from datetime import UTC, date, datetime

from pydantic import TypeAdapter

from app.application.apod.errors import APOD_TRANSLATION_UNAVAILABLE
from app.application.shared.cache import get_or_load
from app.application.shared.errors import ExternalServiceError
from app.domain.apod.models import Apod
from app.domain.apod.ports import ApodProvider, ApodTranslator
from app.domain.apod.rules import ensure_requestable
from app.domain.shared.language import Language
from app.domain.shared.ports import Cache

logger = logging.getLogger(__name__)

# An APOD never changes once published: its translation is kept for a month.
TRANSLATION_TTL_SECONDS = 30 * 24 * 60 * 60

_APOD = TypeAdapter(Apod)


def _utc_today() -> date:
    return datetime.now(UTC).date()


async def _translate(
    translator: ApodTranslator, apod: Apod, language: Language
) -> Apod:
    texts = await translator.translate([apod.title, apod.explanation], language)
    if len(texts) != 2:
        raise ExternalServiceError(
            APOD_TRANSLATION_UNAVAILABLE, "The translator answered the wrong count"
        )
    title, explanation = texts
    return apod.model_copy(update={"title": title, "explanation": explanation})


class ApodService:
    def __init__(
        self,
        provider: ApodProvider,
        today: Callable[[], date] = _utc_today,
        *,
        translator: ApodTranslator | None = None,
        cache: Cache | None = None,
    ) -> None:
        self._provider = provider
        self._today = today
        self._translator = translator
        self._cache = cache

    async def get_apod(
        self, day: date | None = None, language: Language | None = None
    ) -> Apod:
        """Return the APOD of ``day``, or of today when no date is given.

        With a ``language`` other than English, the title and the explanation
        come translated (TG-869). If they cannot be, the APOD keeps the NASA's
        English: a missing translation is not an error.

        Raises:
            ValidationError: APOD_DATE_IN_FUTURE or APOD_DATE_BEFORE_START.
            ExternalServiceError: propagated from the provider.
        """
        if day is None:
            apod = await self._provider.get_today()
        else:
            ensure_requestable(day, self._today())
            apod = await self._provider.get_by_date(day)
        if language is None or language is Language.EN:
            return apod
        return await self._translated(apod, language)

    async def _translated(self, apod: Apod, language: Language) -> Apod:
        translator, cache = self._translator, self._cache
        if translator is None or cache is None:
            return apod
        key = f"apod:{apod.apod_date.isoformat()}:{language}"
        try:
            return await get_or_load(
                cache,
                key,
                lambda: _translate(translator, apod, language),
                _APOD,
                TRANSLATION_TTL_SECONDS,
            )
        except ExternalServiceError:
            # Nothing is cached: the next request tries again.
            logger.warning("APOD translation unavailable, serving the original")
            return apod
