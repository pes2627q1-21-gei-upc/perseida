"""SkyfieldLunarCalculator against known lunar references (TG-55, criterion 4).

Reference values: full and new moons from the USNO (see test_skyfield_source),
the lunar eclipses of 2026 (total on 3 March at 11:33 UTC, partial on 28 August
at 04:13 UTC) and the physical ranges of the Moon's distance (perigee 356,400
to 370,400 km, apogee 404,000 to 406,700 km). Tolerances, not exact values.
"""

import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.domain.events.ports import LunarCalculator
from app.domain.events.technical_data import LunarTechnicalData
from app.infrastructure.events.skyfield_lunar import SkyfieldLunarCalculator

FIXTURE = Path(__file__).parents[2].parent / "fixtures" / "events" / "lunar.json"
FULL_MOON = datetime(2026, 11, 24, 14, 53, 34, tzinfo=UTC)
NEW_MOON = datetime(2026, 11, 9, 7, 2, 7, tzinfo=UTC)
TOTAL_ECLIPSE = datetime(2026, 3, 3, 11, 33, 41, tzinfo=UTC)
PARTIAL_ECLIPSE = datetime(2026, 8, 28, 4, 12, 53, tzinfo=UTC)


@pytest.fixture(scope="module")
def calculator() -> SkyfieldLunarCalculator:
    return SkyfieldLunarCalculator()


@pytest.fixture(scope="module")
def month_of_distances(
    calculator: SkyfieldLunarCalculator,
) -> list[tuple[datetime, LunarTechnicalData]]:
    start = datetime(2026, 12, 1, tzinfo=UTC)
    return [
        (at, calculator.compute(at))
        for at in (start + timedelta(hours=h) for h in range(0, 28 * 24, 2))
    ]


def test_it_satisfies_the_port(calculator: SkyfieldLunarCalculator) -> None:
    port: LunarCalculator = calculator

    assert isinstance(port.compute(FULL_MOON), LunarTechnicalData)


def test_the_fixture_full_moon_is_almost_fully_lit(
    calculator: SkyfieldLunarCalculator,
) -> None:
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    at = datetime.fromisoformat(fixture["starts_at"])

    data = calculator.compute(at)

    assert data.illumination_pct is not None
    assert data.illumination_pct > 99.0


def test_a_new_moon_is_almost_dark(calculator: SkyfieldLunarCalculator) -> None:
    data = calculator.compute(NEW_MOON)

    assert data.illumination_pct is not None
    assert data.illumination_pct < 1.0


def test_a_week_after_the_new_moon_it_is_a_half_moon(
    calculator: SkyfieldLunarCalculator,
) -> None:
    data = calculator.compute(NEW_MOON + timedelta(days=7.4))

    assert data.illumination_pct is not None
    # The quarter falls 6.5-8 days after the new moon, so allow a wide band.
    assert 35.0 < data.illumination_pct < 65.0


def test_distance_and_angular_size_are_physical_and_consistent(
    calculator: SkyfieldLunarCalculator,
) -> None:
    data = calculator.compute(FULL_MOON)

    assert data.distance_km is not None
    assert 356_400 <= data.distance_km <= 406_700
    assert data.angular_diameter_arcmin is not None
    # 3474.8 km diameter seen from the distance, in arcminutes.
    expected = 3474.8 / data.distance_km * (180 * 60 / 3.141592653589793)
    assert data.angular_diameter_arcmin == pytest.approx(expected, rel=1e-3)
    assert 29.0 < data.angular_diameter_arcmin < 34.0


def test_the_closest_instant_of_a_month_is_a_perigee(
    month_of_distances: list[tuple[datetime, LunarTechnicalData]],
) -> None:
    data = min(month_of_distances, key=lambda item: item[1].distance_km or 1e9)[1]

    assert data.apsis == "perigee"
    assert data.distance_km is not None
    assert 356_400 <= data.distance_km <= 370_400


def test_the_farthest_instant_of_a_month_is_an_apogee(
    month_of_distances: list[tuple[datetime, LunarTechnicalData]],
) -> None:
    data = max(month_of_distances, key=lambda item: item[1].distance_km or 0)[1]

    assert data.apsis == "apogee"
    assert data.distance_km is not None
    assert 404_000 <= data.distance_km <= 406_700


def test_an_instant_at_mean_distance_has_no_apsis(
    month_of_distances: list[tuple[datetime, LunarTechnicalData]],
) -> None:
    mean = [
        d
        for _, d in month_of_distances
        if d.distance_km and 380_000 < d.distance_km < 389_000
    ]

    assert mean
    assert all(d.apsis is None for d in mean)


def test_a_total_lunar_eclipse_has_type_and_magnitudes(
    calculator: SkyfieldLunarCalculator,
) -> None:
    data = calculator.compute(TOTAL_ECLIPSE)

    assert data.eclipse_type == "Total"
    assert data.umbral_magnitude is not None
    assert 1.0 < data.umbral_magnitude < 1.4
    assert data.penumbral_magnitude is not None
    assert data.penumbral_magnitude > data.umbral_magnitude


def test_a_partial_lunar_eclipse_has_a_magnitude_below_one(
    calculator: SkyfieldLunarCalculator,
) -> None:
    data = calculator.compute(PARTIAL_ECLIPSE)

    assert data.eclipse_type == "Partial"
    assert data.umbral_magnitude is not None
    assert 0.0 < data.umbral_magnitude < 1.0


def test_a_full_moon_without_eclipse_has_no_eclipse_data(
    calculator: SkyfieldLunarCalculator,
) -> None:
    data = calculator.compute(FULL_MOON)

    assert data.eclipse_type is None
    assert data.umbral_magnitude is None
    assert data.penumbral_magnitude is None


def test_an_instant_outside_the_ephemeris_returns_empty_data_and_warns(
    calculator: SkyfieldLunarCalculator, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.WARNING):
        data = calculator.compute(datetime(2035, 1, 1, tzinfo=UTC))

    assert data == LunarTechnicalData()
    assert "ephemeris" in caplog.text.lower()


def test_tg55_waxing_just_after_the_new_moon(
    calculator: SkyfieldLunarCalculator,
) -> None:
    assert calculator.compute(NEW_MOON + timedelta(days=3)).waxing is True


def test_tg55_waxing_just_before_the_full_moon(
    calculator: SkyfieldLunarCalculator,
) -> None:
    assert calculator.compute(FULL_MOON - timedelta(days=3)).waxing is True


def test_tg55_waning_just_after_the_full_moon(
    calculator: SkyfieldLunarCalculator,
) -> None:
    assert calculator.compute(FULL_MOON + timedelta(days=3)).waxing is False


def test_tg55_waning_just_before_the_new_moon(
    calculator: SkyfieldLunarCalculator,
) -> None:
    assert calculator.compute(NEW_MOON - timedelta(days=3)).waxing is False


def test_tg55_waxing_is_none_outside_the_ephemeris(
    calculator: SkyfieldLunarCalculator,
) -> None:
    assert calculator.compute(datetime(2035, 1, 1, tzinfo=UTC)).waxing is None


def test_tg55_c4_threads_computing_at_once_get_the_same_results(
    calculator: SkyfieldLunarCalculator,
) -> None:
    instants = [FULL_MOON + timedelta(hours=7 * n) for n in range(24)]
    expected = [calculator.compute(at) for at in instants]

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(calculator.compute, instants * 4))

    assert results == expected * 4


def test_tg55_c4_the_ephemeris_is_never_read_by_two_threads_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Skyfield/jplephem load their segments lazily without a lock around it, so
    # the calculator serialises the reads itself.
    calculator = SkyfieldLunarCalculator()
    inside = 0
    peak = 0
    guard = threading.Lock()

    def slow(at: datetime) -> LunarTechnicalData:
        nonlocal inside, peak
        with guard:
            inside += 1
            peak = max(peak, inside)
        time.sleep(0.02)
        with guard:
            inside -= 1
        return LunarTechnicalData()

    monkeypatch.setattr(calculator, "_compute", slow)

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(calculator.compute, [FULL_MOON] * 16))

    assert peak == 1
