import asyncio
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from pydantic import TypeAdapter
from pydantic import ValidationError as PydanticValidationError

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.observation_zones.models import CloudForecast, check_observation_time
from app.domain.observation_zones.ports import CloudForecastSource
from app.domain.shared.location import Location
from app.domain.shared.ports import Cache

# Open-Meteo updates its forecast every hour (TG-69, criterion 3). A fresh one
# never outlives midnight UTC, when Open-Meteo reaches one day more (criterion 5).
FORECAST_TTL_SECONDS = 3600
# The last good forecast, served while Open-Meteo is down (criterion 4).
LAST_GOOD_TTL_SECONDS = 24 * 3600
# After a failure Open-Meteo is not called again for 15 minutes (criterion 4).
UNAVAILABLE_TTL_SECONDS = 15 * 60
_UNAVAILABLE_KEY = "weather:unavailable"

_FORECAST = TypeAdapter(CloudForecast)


def _key(place: Location) -> str:
    return f"weather:{place.latitude},{place.longitude}"


def _last_good_key(place: Location) -> str:
    return f"weather:last:{place.latitude},{place.longitude}"


def _unavailable() -> ExternalServiceError:
    return ExternalServiceError(WEATHER_UNAVAILABLE, "No weather forecast to serve")


def _now() -> datetime:
    return datetime.now(UTC)


def _fresh_ttl(now: datetime) -> int:
    """One hour, or the seconds left until midnight UTC if fewer."""
    today = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    left = (today + timedelta(days=1) - now).total_seconds()
    return max(1, min(FORECAST_TTL_SECONDS, int(left)))


class SkyConditionsService:
    """Cloud cover of places at an instant, from the weather provider (TG-69)."""

    def __init__(
        self,
        source: CloudForecastSource,
        cache: Cache,
        clock: Callable[[], datetime] = _now,
        lock: asyncio.Lock | None = None,
    ) -> None:
        """``lock`` is shared by the services of every request, so concurrent
        requests with an empty cache make a single provider call."""
        self._source = source
        self._cache = cache
        self._clock = clock
        self._lock = lock or asyncio.Lock()

    async def cloud_cover(
        self, places: list[Location], at: datetime | None = None
    ) -> list[int]:
        """Return the cloud cover (0-100 %) of each of ``places`` at ``at`` (now
        if None), in the same order.

        Raises:
            ValidationError: OBSERVATION_TIME_OUT_OF_RANGE, before any call.
            ExternalServiceError: WEATHER_UNAVAILABLE if there is no forecast
                covering ``at`` for some place.
        """
        now = self._clock()
        instant = now if at is None else at
        check_observation_time(instant, now=now)
        covers = []
        for forecast in await self._forecasts(places, now):
            cover = forecast.cloud_cover_at(instant)
            if cover is None:
                raise _unavailable()
            covers.append(cover)
        return covers

    async def _forecasts(
        self, places: list[Location], now: datetime
    ) -> list[CloudForecast]:
        """The cached forecasts; the missing ones in a single provider call."""
        found = {place: await self._cached(_key(place)) for place in places}
        missing = [place for place, forecast in found.items() if forecast is None]
        if missing:
            async with self._lock:
                # Another request may have saved them while this one waited.
                for place in missing:
                    found[place] = await self._cached(_key(place))
                missing = [place for place in missing if found[place] is None]
                if missing:
                    found.update(await self._fetch(missing, now))
        forecasts = []
        for place in places:
            forecast = found[place]
            if forecast is None:
                raise _unavailable()
            forecasts.append(forecast)
        return forecasts

    async def _fetch(
        self, places: list[Location], now: datetime
    ) -> dict[Location, CloudForecast | None]:
        if await self._cache.get(_UNAVAILABLE_KEY) is None:
            try:
                fetched = await self._source.forecasts(places)
                if any(not forecast.hours for forecast in fetched):
                    # Never saved: it would replace the last good forecast.
                    raise _unavailable()
            except ExternalServiceError:
                await self._cache.set(_UNAVAILABLE_KEY, "1", UNAVAILABLE_TTL_SECONDS)
            else:
                for forecast in fetched:
                    await self._save(forecast, _fresh_ttl(now))
                return {forecast.location: forecast for forecast in fetched}
        return {place: await self._cached(_last_good_key(place)) for place in places}

    async def _save(self, forecast: CloudForecast, ttl: int) -> None:
        value = _FORECAST.dump_json(forecast).decode()
        place = forecast.location
        await self._cache.set(_key(place), value, ttl)
        await self._cache.set(_last_good_key(place), value, LAST_GOOD_TTL_SECONDS)

    async def _cached(self, key: str) -> CloudForecast | None:
        value = await self._cache.get(key)
        if value is None:
            return None
        try:
            return _FORECAST.validate_json(value)
        except PydanticValidationError:
            # Saved by an older model: nothing in the cache is essential.
            return None
