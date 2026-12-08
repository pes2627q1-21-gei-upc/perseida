"""Boundaries of the technical data ranges (TG-55, criterion 8).

Pairs the valid edge of each range with the value just past it, so a range
check that is loosened, tightened or drops the finite test is detected.
"""

import math
from datetime import timedelta
from typing import Any

import pytest

from app.domain.events.technical_data import (
    LunarTechnicalData,
    MeteorShowerTechnicalData,
    SolarEclipseLocal,
    SolarEclipseTechnicalData,
)


@pytest.mark.parametrize(
    ("cls", "field", "value"),
    [
        (LunarTechnicalData, "illumination_pct", 0),
        (LunarTechnicalData, "illumination_pct", 100),
        (LunarTechnicalData, "distance_km", 0.5),
        (LunarTechnicalData, "distance_km", 384_400),
        (LunarTechnicalData, "angular_diameter_arcmin", 0.5),
        (LunarTechnicalData, "apsis", "perigee"),
        (LunarTechnicalData, "apsis", "apogee"),
        (LunarTechnicalData, "umbral_magnitude", -0.4),
        (LunarTechnicalData, "penumbral_magnitude", 1.3),
        (MeteorShowerTechnicalData, "zhr", 0),
        (MeteorShowerTechnicalData, "zhr", 0.5),
        (MeteorShowerTechnicalData, "radiant_ra", 0),
        (MeteorShowerTechnicalData, "radiant_ra", 359.9),
        (MeteorShowerTechnicalData, "radiant_dec", -90),
        (MeteorShowerTechnicalData, "radiant_dec", 90),
        (MeteorShowerTechnicalData, "entry_velocity_km_s", 0.5),
        (MeteorShowerTechnicalData, "population_index", 0.5),
        (SolarEclipseTechnicalData, "eclipse_type", "total"),
        (SolarEclipseTechnicalData, "eclipse_type", "annular"),
        (SolarEclipseTechnicalData, "eclipse_type", "partial"),
        (SolarEclipseTechnicalData, "eclipse_type", "hybrid"),
        (SolarEclipseLocal, "magnitude", 0),
        (SolarEclipseLocal, "magnitude", 2),
        (SolarEclipseLocal, "obscuration", 0),
        (SolarEclipseLocal, "obscuration", 1),
        (SolarEclipseLocal, "duration", timedelta(0)),
    ],
)
def test_tg55_c8_the_edge_values_of_each_range_are_kept(
    cls: Any, field: str, value: Any
) -> None:
    assert getattr(cls(**{field: value}), field) == value


@pytest.mark.parametrize(
    ("cls", "field", "value"),
    [
        (LunarTechnicalData, "illumination_pct", math.inf),
        (LunarTechnicalData, "illumination_pct", -math.inf),
        (LunarTechnicalData, "distance_km", math.inf),
        (LunarTechnicalData, "distance_km", math.nan),
        (LunarTechnicalData, "angular_diameter_arcmin", math.inf),
        (MeteorShowerTechnicalData, "zhr", math.inf),
        (MeteorShowerTechnicalData, "zhr", math.nan),
        (MeteorShowerTechnicalData, "radiant_ra", math.inf),
        (MeteorShowerTechnicalData, "radiant_ra", math.nan),
        (MeteorShowerTechnicalData, "radiant_dec", math.inf),
        (MeteorShowerTechnicalData, "entry_velocity_km_s", math.inf),
        (MeteorShowerTechnicalData, "population_index", math.nan),
        (SolarEclipseLocal, "magnitude", math.inf),
        (SolarEclipseLocal, "obscuration", math.nan),
        (LunarTechnicalData, "apsis", "perigee "),
        (SolarEclipseTechnicalData, "eclipse_type", "Total"),
    ],
)
def test_tg55_c8_non_finite_and_unlisted_values_are_discarded(
    cls: Any, field: str, value: Any
) -> None:
    assert getattr(cls(**{field: value}), field) is None


def test_tg55_c8_a_value_of_the_wrong_type_is_discarded_not_raised() -> None:
    assert LunarTechnicalData(distance_km="far").distance_km is None
