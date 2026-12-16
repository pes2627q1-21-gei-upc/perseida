"""Moon figures at an instant, computed offline with Skyfield (TG-55, ADR-0031)."""

import logging
import math
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from jplephem.exceptions import OutOfRangeError
from skyfield import almanac, eclipselib
from skyfield.errors import EphemerisRangeError

from app.domain.events.technical_data import Apsis, LunarTechnicalData
from app.infrastructure.events.ephemeris import EPHEMERIS_PATH, load_ephemeris

logger = logging.getLogger(__name__)

# Mean lunar radius (IAU/NASA Moon fact sheet), used for the angular diameter.
MOON_RADIUS_KM = 1737.4

# ``apsis`` flags the Moon as NEAR perigee or apogee at the instant, not the exact
# apsis: "perigee" when its distance is at most PERIGEE_MAX_KM (368,000 km, about
# 1.3 % above the mean perigee of 363,300 km) and "apogee" when it is at least
# APOGEE_MIN_KM (400,500 km, about 1.2 % below the mean apogee of 405,500 km);
# otherwise None. Real perigees range 356,400-370,400 km, so a weak perigee
# (above 368,000 km) is not flagged, and the Moon is also flagged for hours
# around a perigee, not only at its minimum. The mean distance (384,400 km) is
# never flagged.
PERIGEE_MAX_KM = 368_000.0
APOGEE_MIN_KM = 400_500.0

# A lunar eclipse belongs to an instant if its greatest eclipse is this close.
ECLIPSE_TOLERANCE = timedelta(minutes=30)
_ECLIPSE_SEARCH = timedelta(days=1)


def _apsis(distance_km: float) -> Apsis | None:
    if distance_km <= PERIGEE_MAX_KM:
        return "perigee"
    if distance_km >= APOGEE_MIN_KM:
        return "apogee"
    return None


class SkyfieldLunarCalculator:
    """Illumination, distance, size, apsis and eclipse magnitudes of the Moon."""

    def __init__(self, ephemeris_path: Path = EPHEMERIS_PATH) -> None:
        self._ephemeris, self._timescale = load_ephemeris(ephemeris_path)
        # ``compute`` runs in worker threads (asyncio.to_thread) from concurrent
        # requests. jplephem maps the coefficients of each SPK segment lazily on
        # first use (``map_array`` and the segment's cached ``_data`` check and
        # set their state without a lock; only the file reads are locked), and
        # Skyfield keeps no guarantee of thread safety. That cannot be shown safe
        # from the installed sources (skyfield 1.55, jplephem 2.24), so the
        # reads are serialised; a call takes milliseconds.
        self._lock = threading.Lock()

    def compute(self, at: datetime) -> LunarTechnicalData:
        """CPU-bound (call it off the event loop); empty outside the ephemeris."""
        try:
            with self._lock:
                return self._compute(at)
        # Skyfield and jplephem (used by eclipselib) raise their own error.
        except EphemerisRangeError, OutOfRangeError:
            logger.warning("Instant %s is outside the ephemeris range", at.isoformat())
            return LunarTechnicalData()

    def _compute(self, at: datetime) -> LunarTechnicalData:
        moment = at.astimezone(UTC)
        time = self._timescale.from_datetime(moment)
        eph = self._ephemeris
        position = eph["earth"].at(time).observe(eph["moon"]).apparent()
        distance_km = float(position.distance().km)
        diameter = 2 * math.asin(MOON_RADIUS_KM / distance_km)
        return LunarTechnicalData(
            illumination_pct=float(position.fraction_illuminated(eph["sun"])) * 100,
            distance_km=distance_km,
            angular_diameter_arcmin=math.degrees(diameter) * 60,
            apsis=_apsis(distance_km),
            # Moon minus Sun ecliptic longitude in [0, 180): the phase grows.
            waxing=float(almanac.moon_phase(eph, time).degrees) < 180,
            **self._eclipse(moment),
        )

    def _eclipse(self, moment: datetime) -> dict[str, Any]:
        times, kinds, details = eclipselib.lunar_eclipses(
            self._timescale.from_datetime(moment - _ECLIPSE_SEARCH),
            self._timescale.from_datetime(moment + _ECLIPSE_SEARCH),
            self._ephemeris,
        )
        for index, found in enumerate(times.utc_datetime()):
            if abs(found - moment) <= ECLIPSE_TOLERANCE:
                return {
                    "eclipse_type": eclipselib.LUNAR_ECLIPSES[int(kinds[index])],
                    "umbral_magnitude": float(details["umbral_magnitude"][index]),
                    "penumbral_magnitude": float(details["penumbral_magnitude"][index]),
                }
        return {}
