import asyncio
import logging
from collections.abc import Awaitable, Callable

from pydantic import TypeAdapter
from pydantic import ValidationError as PydanticValidationError

from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.asteroids.models import (
    AsteroidApproach,
    AsteroidDetail,
    CloseApproach,
    ImpactRisk,
    with_risks,
)
from app.domain.asteroids.ports import CloseApproachSource, ImpactRiskSource
from app.domain.shared.ports import Cache

logger = logging.getLogger(__name__)

# CAD changes little during a day; Sentry is updated at most once a day (TG-54).
APPROACHES_TTL_SECONDS = 6 * 3600
RISKS_TTL_SECONDS = 24 * 3600
# The last good answer, served while JPL is down (TG-54, criterion 6).
LAST_GOOD_TTL_SECONDS = 7 * 24 * 3600
# The detail covers the next 10 years at 0.2 au or less (decision of Manel).
DETAIL_YEARS = 10
DETAIL_MAX_DISTANCE_AU = 0.2

_APPROACHES = TypeAdapter(list[CloseApproach])
_RISKS = TypeAdapter(list[ImpactRisk])
_RISKS_KEY = "sentry"


class AsteroidService:
    """Near-Earth asteroids from JPL: close approaches and impact risk (TG-54)."""

    def __init__(
        self,
        approaches: CloseApproachSource,
        risks: ImpactRiskSource,
        cache: Cache,
        lock: asyncio.Lock | None = None,
    ) -> None:
        """``lock`` is shared by the services of every request, so concurrent
        requests with an empty cache make a single call to JPL."""
        self._approaches = approaches
        self._risks = risks
        self._cache = cache
        self._lock = lock or asyncio.Lock()

    async def close_approaches(
        self, days: int, max_distance_au: float
    ) -> list[AsteroidApproach]:
        """The approaches of the next ``days`` days at ``max_distance_au`` or
        less, each with its risk, by date; at most one call to CAD and one to
        Sentry.

        Raises:
            ExternalServiceError: ASTEROID_DATA_UNAVAILABLE if CAD fails and
                there is no saved answer.
        """
        approaches = await self._cached(
            f"cad:{days}:{max_distance_au}",
            lambda: self._approaches.upcoming(days, max_distance_au),
            _APPROACHES,
            APPROACHES_TTL_SECONDS,
        )
        return with_risks(approaches, await self._known_risks())

    async def detail(self, designation: str) -> AsteroidDetail:
        """One object, its risk and its approaches of the next 10 years.

        Raises:
            NotFoundError: ASTEROID_NOT_FOUND; nothing is cached then.
            ExternalServiceError: ASTEROID_DATA_UNAVAILABLE.
        """
        approaches = await self._cached(
            f"cad:des:{designation}",
            lambda: self._approaches.of(
                designation, DETAIL_YEARS, DETAIL_MAX_DISTANCE_AU
            ),
            _APPROACHES,
            APPROACHES_TTL_SECONDS,
        )
        return AsteroidDetail.of(designation, approaches, await self._known_risks())

    async def _known_risks(self) -> list[ImpactRisk]:
        """Sentry's risks; none if Sentry fails with nothing saved, since the
        approaches are still worth showing (decision of Manel, 02/12/2026)."""
        try:
            return await self._cached(
                _RISKS_KEY, self._risks.risks, _RISKS, RISKS_TTL_SECONDS
            )
        except ExternalServiceError:
            logger.warning("Sentry unavailable: approaches without impact risk")
            return []

    async def _cached[T](
        self,
        name: str,
        load: Callable[[], Awaitable[T]],
        adapter: TypeAdapter[T],
        ttl_seconds: int,
    ) -> T:
        key, last_key = f"asteroids:{name}", f"asteroids:last:{name}"
        value = await self._get(key, adapter)
        if value is not None:
            return value
        async with self._lock:
            # Another request may have saved it while this one waited.
            value = await self._get(key, adapter)
            if value is not None:
                return value
            try:
                value = await load()
            except ExternalServiceError:
                value = await self._get(last_key, adapter)
                if value is None:
                    raise ExternalServiceError(
                        ASTEROID_DATA_UNAVAILABLE, "No asteroid data to serve"
                    ) from None
                return value
            raw = adapter.dump_json(value).decode()
            await self._cache.set(key, raw, ttl_seconds)
            await self._cache.set(last_key, raw, LAST_GOOD_TTL_SECONDS)
            return value

    async def _get[T](self, key: str, adapter: TypeAdapter[T]) -> T | None:
        raw = await self._cache.get(key)
        if raw is None:
            return None
        try:
            return adapter.validate_json(raw)
        except PydanticValidationError:
            # Saved by an older model: nothing in the cache is essential.
            return None
