"""Rocket launches from Launch Library 2 (The Space Devs), ADR-0031."""

import asyncio
import logging
import time
from collections.abc import Callable
from typing import Any

import httpx
from pydantic import AwareDatetime, BaseModel
from pydantic import ValidationError as PydanticValidationError

from app.application.shared.errors import ExternalServiceError
from app.domain.events.models import (
    EventCategory,
    EventDraft,
    EventSourceName,
    Location,
)
from app.domain.events.technical_data import LaunchTechnicalData
from app.domain.shared.errors import DomainError
from app.domain.shared.text import safe_https_url

logger = logging.getLogger(__name__)

LAUNCH_LIBRARY_URL = "https://ll.thespacedevs.com/2.3.0/launches/upcoming/"
# The free tier allows 15 calls per hour; Perseida makes at most one (TG-50).
_MIN_SECONDS_BETWEEN_CALLS = 3600
# Launches per call: the next ones in date order, enough for the 30 days the
# API serves (``GET /api/events/upcoming`` accepts up to 30).
_PAGE_SIZE = 100
# Longest text kept of a launch's rocket, provider, status, mission or pad.
MAX_TEXT_LENGTH = 200
_MALFORMED = object()


class _Mission(BaseModel):
    description: str | None = None


class _Pad(BaseModel):
    latitude: float | None = None
    longitude: float | None = None


class _Launch(BaseModel):
    """Fields of a launch that Perseida reads; the rest are ignored."""

    id: str
    url: str
    name: str
    window_start: AwareDatetime
    window_end: AwareDatetime
    mission: _Mission | None
    pad: _Pad | None = None


class _Page(BaseModel):
    # Each item is validated alone: a broken one is discarded, not the page.
    results: list[Any]


def _location(pad: _Pad | None) -> Location | None:
    if pad is None or pad.latitude is None or pad.longitude is None:
        return None
    return Location(latitude=pad.latitude, longitude=pad.longitude)


def _warn_unusable_field(record: Any, field: str) -> None:
    launch_id = record.get("id", "?") if isinstance(record, dict) else "?"
    logger.warning("Discarded unusable launch field %s for launch %s", field, launch_id)


def _text(value: Any, record: Any, field: str) -> str | None:
    """Return a safe, capped text field, warning when a present value is unusable."""
    if value is None:
        return None
    if value is _MALFORMED or not isinstance(value, str):
        _warn_unusable_field(record, field)
        return None
    if not value.strip() or "\x00" in value:
        _warn_unusable_field(record, field)
        return None
    if isinstance(value, str):
        return value.strip()[:MAX_TEXT_LENGTH].rstrip()
    return None


def _at(record: Any, *path: str) -> Any:
    """The value at ``path`` in nested objects, or None if any step is missing."""
    for key in path:
        if record is None:
            return None
        if not isinstance(record, dict):
            return _MALFORMED
        if key not in record:
            return None
        record = record[key]
    return record


def _first_family(configuration: Any, record: Any) -> str | None:
    """Name of the first family of a rocket configuration.

    In 2.3.0 a configuration has ``families``, widest first (Falcon, Falcon 9).
    """
    families = _at(configuration, "families")
    if families is None:
        return None
    if families is _MALFORMED or not isinstance(families, list):
        _warn_unusable_field(record, "rocket_family")
        return None
    if not families:
        return None
    if not isinstance(families[0], dict):
        _warn_unusable_field(record, "rocket_family")
        return None
    return _text(_at(families[0], "name"), record, "rocket_family")


def _technical_data(record: Any) -> dict[str, Any]:
    """Rocket, provider, status, mission and pad of a launch, as given.

    Each field is read on its own: an absent or malformed one is None and
    never discards the launch. The keys are those of ``LaunchTechnicalData``.
    """
    configuration = _at(record, "rocket", "configuration")
    return LaunchTechnicalData(
        rocket_name=_text(_at(configuration, "name"), record, "rocket_name"),
        rocket_family=_first_family(configuration, record),
        provider=_text(
            _at(record, "launch_service_provider", "name"), record, "provider"
        ),
        status=_text(_at(record, "status", "name"), record, "status"),
        mission_type=_text(_at(record, "mission", "type"), record, "mission_type"),
        orbit=_text(_at(record, "mission", "orbit", "name"), record, "orbit"),
        pad_name=_text(_at(record, "pad", "name"), record, "pad_name"),
    ).model_dump()


def _to_draft(record: Any) -> EventDraft | None:
    """Return the draft of ``record``, or None (logged) if it is incomplete."""
    try:
        launch = _Launch.model_validate(record)
        return EventDraft(
            source=EventSourceName.LAUNCH_LIBRARY_2,
            external_id=launch.id,
            title=launch.name,
            summary=launch.mission.description if launch.mission else "",
            category=EventCategory.LAUNCH,
            starts_at=launch.window_start,
            ends_at=launch.window_end,
            location=_location(launch.pad),
            source_url=safe_https_url(launch.url),
            technical_data=_technical_data(record),
        )
    except PydanticValidationError, DomainError:
        launch_id = record.get("id", "?") if isinstance(record, dict) else "?"
        logger.warning("Discarded incomplete launch %s", launch_id)
        return None


class LaunchLibraryEventSource:
    """Upcoming launches. One instance per process: it enforces the quota."""

    name = EventSourceName.LAUNCH_LIBRARY_2
    ttl_seconds = 3600

    def __init__(
        self,
        http: httpx.AsyncClient,
        url: str = LAUNCH_LIBRARY_URL,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._http = http
        self._url = url
        self._clock = clock
        self._lock = asyncio.Lock()
        self._last_call: float | None = None
        self._last_drafts: list[EventDraft] = []
        self._last_error: ExternalServiceError | None = None

    async def fetch(self) -> list[EventDraft]:
        """Return the upcoming launches; if Launch Library 2 was called less
        than an hour ago, those of that call again.

        The cache marks already space the calls; this holds even without Redis
        or with concurrent requests, and a skipped call is not a failure. A
        request that arrives while another stores the launches stores them too,
        so it never answers without them, and it retries a failed store.
        """
        async with self._lock:
            now = self._clock()
            if (
                self._last_call is not None
                and now - self._last_call < _MIN_SECONDS_BETWEEN_CALLS
            ):
                logger.debug("Launch Library 2 called less than 1 h ago; skipped")
                # After a failure, fail again: an empty success would be marked
                # fresh for an hour by the service (TG-737).
                if self._last_error is not None:
                    # A new exception each time: re-raising the stored one would
                    # grow its traceback for the whole hour.
                    raise ExternalServiceError(
                        self._last_error.code, self._last_error.message
                    ) from self._last_error.__cause__
                return list(self._last_drafts)
            self._last_call = now
            try:
                page = await self._get_page()
            except ExternalServiceError as exc:
                self._last_error = exc
                raise
            self._last_error = None
            self._last_drafts = [
                draft for record in page.results if (draft := _to_draft(record))
            ]
            return list(self._last_drafts)

    async def _get_page(self) -> _Page:
        try:
            response = await self._http.get(
                self._url, params={"limit": _PAGE_SIZE, "mode": "normal"}
            )
            response.raise_for_status()
            return _Page.model_validate_json(response.content)
        except (httpx.HTTPError, PydanticValidationError) as exc:
            raise ExternalServiceError(
                "EVENT_SOURCE_UNAVAILABLE", f"Launch Library 2 failed: {exc}"
            ) from exc
