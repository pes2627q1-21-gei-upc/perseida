"""Local circumstances of a solar eclipse from the USNO API (TG-55, ADR-0031).

Endpoint ``/api/eclipses/solar/date`` (no key): ``date``, ``coords`` (``lat,lon``)
and ``height`` (metres). Times are UT (its default ``tz``), obscuration is a
percentage (``"99.8%"``) and durations look like ``"1h 19m 49.4s"``.
"""

import asyncio
import logging
import re
import time
from datetime import UTC, date, datetime, timedelta
from datetime import time as datetime_time
from typing import Any

import httpx
from pydantic import BaseModel, TypeAdapter
from pydantic import ValidationError as PydanticValidationError

from app.application.shared.cache import get_or_load
from app.domain.events.technical_data import SolarEclipseLocal
from app.domain.shared.ports import Cache

logger = logging.getLogger(__name__)

USNO_LOCAL_URL = "https://aa.usno.navy.mil/api/eclipses/solar/date"

# The circumstances of a past or future eclipse are a prediction that does not
# change with time: a week avoids USNO calls for the same place and day (its
# quota is shared and not documented) and still picks up a revision of the
# ephemeris. "No eclipse that day" is as static, so it is cached as long.
LOCAL_TTL_SECONDS = 7 * 24 * 3600
# After a failure USNO is not asked again for that place and day for a minute:
# enough to absorb a burst during an outage without hiding its recovery.
FAILURE_TTL_SECONDS = 60
_TOTAL_TIMEOUT_SECONDS = 10
_USNO_RATE_LIMIT_CAPACITY = 5
_USNO_RATE_LIMIT_REFILL_PER_SECOND = 30 / 60

# One decimal is about 11 km. The circumstances of an eclipse (magnitude,
# obscuration, duration, time of maximum) change very little over that distance,
# and the coarse grid bounds both the number of Redis keys and the calls to USNO
# (whose quota is shared). The request uses the rounded coordinates too, so what
# is cached is exactly what USNO answered for that key.
_PRECISION = 1
_SEA_LEVEL = "0"

_LOCAL = TypeAdapter(SolarEclipseLocal | None)
_DURATION = re.compile(r"^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?$")
_MAXIMUM = "Maximum Eclipse"


class _UnavailableError(Exception):
    """USNO gave no usable answer. Internal: it never leaves the adapter."""


class _LocalData(BaseModel):
    phenomenon: str
    day: str
    time: str


class _Properties(BaseModel):
    year: int | None = None
    month: int | None = None
    magnitude: str | None = None
    obscuration: str | None = None
    duration: str | None = None
    local_data: list[Any] = []


class _Answer(BaseModel):
    properties: _Properties


def _parse_fraction(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return float(value.strip().removesuffix("%")) / 100
    except ValueError:
        return None


def _parse_float(value: str | None) -> float | None:
    try:
        return None if value is None else float(value)
    except ValueError:
        return None


def _parse_duration(value: str | None) -> timedelta | None:
    match = _DURATION.match(value.strip()) if value else None
    if match is None or not any(match.groups()):
        return None
    hours, minutes, seconds = match.groups()
    return timedelta(
        hours=int(hours or 0), minutes=int(minutes or 0), seconds=float(seconds or 0)
    )


def _parse_max_time(properties: _Properties) -> datetime | None:
    for record in properties.local_data:
        try:
            data = _LocalData.model_validate(record)
            if data.phenomenon != _MAXIMUM or None in (
                properties.year,
                properties.month,
            ):
                continue
            moment = datetime_time.fromisoformat(data.time)
            return datetime.combine(
                date(properties.year or 0, properties.month or 0, int(data.day)),
                moment,
                tzinfo=UTC,
            )
        except PydanticValidationError, ValueError:
            return None
    return None


def _to_local(body: bytes) -> SolarEclipseLocal:
    """Return the circumstances in ``body``; raise ``_UnavailableError`` if it has
    none of them (a body USNO would not send for an eclipse)."""
    try:
        properties = _Answer.model_validate_json(body).properties
    except PydanticValidationError as exc:
        raise _UnavailableError("unexpected body") from exc
    local = SolarEclipseLocal(
        magnitude=_parse_float(properties.magnitude),
        obscuration=_parse_fraction(properties.obscuration),
        duration=_parse_duration(properties.duration),
        max_time=_parse_max_time(properties),
    )
    if local == SolarEclipseLocal():
        raise _UnavailableError("no circumstances in the body")
    return local


def _is_no_eclipse(response: httpx.Response) -> bool:
    """Recognize cacheable USNO answers that indicate no local eclipse."""
    if response.status_code != httpx.codes.BAD_REQUEST:
        return False
    try:
        error = response.json().get("error", "")
    except ValueError, AttributeError:
        return False
    if not isinstance(error, str):
        return False
    message = error.lower()
    return "no eclipse" in message or "not visible" in message


class UsnoSolarEclipseLocal:
    """``SolarEclipseLocalCircumstances`` over USNO with a Redis cache.

    One instance per process: its locks give a single USNO call per key
    however many requests arrive at once. A process-local token bucket limits
    outbound calls to 30 per minute with a burst of 5; each HTTP call has a
    10-second total timeout and no retries are made.
    """

    def __init__(
        self,
        http: httpx.AsyncClient,
        cache: Cache,
        url: str = USNO_LOCAL_URL,
    ) -> None:
        self._http = http
        self._cache = cache
        self._url = url
        # key -> (lock, tasks using it); an entry lives while it has users.
        self._locks: dict[str, tuple[asyncio.Lock, int]] = {}
        self._rate_limit_lock = asyncio.Lock()
        self._rate_limit_tokens = float(_USNO_RATE_LIMIT_CAPACITY)
        self._rate_limit_updated_at: float | None = None

    async def get(
        self, event_date: date, latitude: float, longitude: float
    ) -> SolarEclipseLocal | None:
        """Return the circumstances of the eclipse of ``event_date`` at the
        place (to one decimal, about 11 km), or None if there is no eclipse that
        day or USNO is unavailable. Never raises because of USNO."""
        lat = round(latitude, _PRECISION) + 0.0
        lon = round(longitude, _PRECISION) + 0.0
        key = f"eclipse:local:{event_date.isoformat()}:{lat:.1f}:{lon:.1f}"
        async with self._single_flight(key):
            if await self._cache.get(f"{key}:down") is not None:
                return None
            try:
                return await get_or_load(
                    self._cache,
                    key,
                    lambda: self._load(event_date, lat, lon),
                    _LOCAL,
                    LOCAL_TTL_SECONDS,
                )
            except _UnavailableError as exc:
                # The place is personal data: only the day and the reason.
                logger.warning(
                    "USNO local circumstances unavailable for %s: %s",
                    event_date.isoformat(),
                    exc,
                )
                await self._cache.set(f"{key}:down", "1", FAILURE_TTL_SECONDS)
                return None

    def _single_flight(self, key: str) -> _KeyLock:
        return _KeyLock(self._locks, key)

    async def _load(
        self, event_date: date, latitude: float, longitude: float
    ) -> SolarEclipseLocal | None:
        if not await self._consume_usno_rate_limit_token():
            raise _UnavailableError("USNO rate limit exceeded")
        try:
            async with asyncio.timeout(_TOTAL_TIMEOUT_SECONDS):
                response = await self._http.get(
                    self._url,
                    params={
                        "date": event_date.isoformat(),
                        "coords": f"{latitude:.1f},{longitude:.1f}",
                        "height": _SEA_LEVEL,
                    },
                )
        except TimeoutError as exc:
            raise _UnavailableError("TimeoutError") from exc
        except httpx.HTTPError as exc:
            raise _UnavailableError(type(exc).__name__) from exc
        if _is_no_eclipse(response):
            return None
        if response.is_error:
            raise _UnavailableError(f"HTTP {response.status_code}")
        return _to_local(response.content)

    async def _consume_usno_rate_limit_token(self) -> bool:
        async with self._rate_limit_lock:
            now = time.monotonic()
            if self._rate_limit_updated_at is None:
                self._rate_limit_updated_at = now
            else:
                elapsed = max(0.0, now - self._rate_limit_updated_at)
                self._rate_limit_tokens = min(
                    float(_USNO_RATE_LIMIT_CAPACITY),
                    self._rate_limit_tokens
                    + elapsed * _USNO_RATE_LIMIT_REFILL_PER_SECOND,
                )
                self._rate_limit_updated_at = now

            if self._rate_limit_tokens < 1:
                return False
            self._rate_limit_tokens -= 1
            return True


class _KeyLock:
    """Async context manager over the lock of one key, dropped when unused."""

    def __init__(self, locks: dict[str, tuple[asyncio.Lock, int]], key: str) -> None:
        self._locks = locks
        self._key = key

    async def __aenter__(self) -> None:
        lock, users = self._locks.get(self._key, (asyncio.Lock(), 0))
        self._locks[self._key] = (lock, users + 1)
        try:
            await lock.acquire()
        except BaseException:
            # Cancelled while waiting: this task never held the lock, so only
            # its place in the count is given back.
            self._forget()
            raise

    async def __aexit__(self, *_: object) -> None:
        self._locks[self._key][0].release()
        self._forget()

    def _forget(self) -> None:
        lock, users = self._locks[self._key]
        if users == 1:
            del self._locks[self._key]
        else:
            self._locks[self._key] = (lock, users - 1)
