"""Close approaches (CAD) and impact risk (Sentry) from JPL's SSD API (TG-54,
ADR-0039). No API key.

CAD answers ``fields`` and ``data`` rows of strings; Sentry answers a list of
objects. A row that cannot be read is left out with a warning, so one bad row
does not hide the rest.
"""

import asyncio
import logging
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import ValidationError as PydanticValidationError

from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.domain.asteroids.models import CloseApproach, ImpactRisk
from app.domain.shared.errors import NotFoundError

logger = logging.getLogger(__name__)

JPL_API_URL = "https://ssd-api.jpl.nasa.gov"
CAD_PATH = "/cad.api"
SENTRY_PATH = "/sentry.api"
# The whole call, connection included (JPL_TIMEOUT_SECONDS).
_TIMEOUT_SECONDS = 10.0
_DAYS_PER_YEAR = 365.25
# Positions of the CAD fields Perseida reads, fixed by CAD 1.5.
_DES, _CD, _DIST, _DIST_MIN, _DIST_MAX, _V_REL, _H = 0, 3, 4, 5, 6, 7, 10
_CAD_DATE = "%Y-%b-%d %H:%M"


def _unavailable(reason: str) -> ExternalServiceError:
    logger.warning("JPL unusable: %s", reason)
    return ExternalServiceError(
        ASTEROID_DATA_UNAVAILABLE, "The asteroid data is unavailable"
    )


def _approach(row: list[Any]) -> CloseApproach:
    magnitude = row[_H]
    return CloseApproach(
        designation=row[_DES],
        approach_at=datetime.strptime(row[_CD], _CAD_DATE).replace(tzinfo=UTC),
        distance_au=float(row[_DIST]),
        distance_min_au=float(row[_DIST_MIN]),
        distance_max_au=float(row[_DIST_MAX]),
        velocity_km_s=float(row[_V_REL]),
        absolute_magnitude=None if magnitude is None else float(magnitude),
    )


def _risk(row: dict[str, Any]) -> ImpactRisk:
    diameter = row.get("diameter")
    return ImpactRisk(
        designation=row["des"],
        impact_probability=float(row["ip"]),
        palermo_cumulative=float(row["ps_cum"]),
        palermo_max=float(row["ps_max"]),
        torino_max=int(row["ts_max"]),
        potential_impacts=int(row["n_imp"]),
        years=row["range"],
        diameter_km=None if diameter is None else float(diameter),
    )


def _readable[R, T](rows: list[R], read: Any, what: str) -> list[T]:
    found: list[T] = []
    for row in rows:
        try:
            found.append(read(row))
        except (
            KeyError,
            IndexError,
            TypeError,
            ValueError,
            PydanticValidationError,
        ) as error:
            logger.warning("%s row discarded: %r", what, error)
    return found


class JplClient:
    """CloseApproachSource and ImpactRiskSource over JPL. No retries: the
    service caches the last good answer."""

    def __init__(
        self,
        http: httpx.AsyncClient,
        url: str = JPL_API_URL,
        timeout_seconds: float = _TIMEOUT_SECONDS,
    ) -> None:
        self._http = http
        self._url = url
        self._timeout_seconds = timeout_seconds

    async def upcoming(self, days: int, max_distance_au: float) -> list[CloseApproach]:
        return await self._approaches(
            {"date-min": "now", "date-max": f"+{days}", "dist-max": max_distance_au}
        )

    async def of(
        self, designation: str, years: int, max_distance_au: float
    ) -> list[CloseApproach]:
        days = round(years * _DAYS_PER_YEAR)
        return await self._approaches(
            {
                "des": designation,
                "date-min": "now",
                "date-max": f"+{days}",
                "dist-max": max_distance_au,
            }
        )

    async def risks(self) -> list[ImpactRisk]:
        body = await self._get(SENTRY_PATH, {})
        return _readable(self._rows(body), _risk, "Sentry")

    async def _approaches(self, params: dict[str, Any]) -> list[CloseApproach]:
        body = await self._get(CAD_PATH, params)
        return _readable(self._rows(body), _approach, "CAD")

    @staticmethod
    def _rows(body: dict[str, Any]) -> list[Any]:
        rows = body.get("data", [])
        if not isinstance(rows, list):
            raise _unavailable("data is not a list")
        return rows

    async def _get(self, path: str, params: dict[str, Any]) -> dict[str, Any]:
        try:
            # httpx's timeouts apply to each phase; this bounds the whole call.
            async with asyncio.timeout(self._timeout_seconds):
                response = await self._http.get(f"{self._url}{path}", params=params)
            body: Any = response.json() if response.content else None
        except (httpx.HTTPError, TimeoutError, ValueError) as error:
            raise _unavailable(repr(error)) from error
        # Perseida sets every other parameter, so a 400 for a designation is
        # about the designation (an unknown object, a wrong character...): a
        # 404, never a JPL failure that would mark CAD as down.
        if response.status_code == 400 and "des" in params:
            raise NotFoundError(ASTEROID_NOT_FOUND, "Unknown asteroid designation")
        if response.is_error or not isinstance(body, dict):
            raise _unavailable(f"status {response.status_code}")
        return body
