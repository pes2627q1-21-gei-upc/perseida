"""The range checks of the technical data, called directly (TG-55, criterion 8).

The checks are built once, when the value-object classes are defined, so a
mutation of the factories is only seen by a test that calls them at run time.
Each case pairs the valid edge with the value just past it.
"""

import math
from datetime import timedelta
from typing import Any

import pytest

from app.domain.events.technical_data import (
    SolarEclipseLocal,
    _between,
    _from_to_below,
    _not_negative_duration,
    _one_of,
)


def test_tg55_c8_between_includes_both_edges_and_excludes_what_is_past_them() -> None:
    check = _between(0, 100)

    assert check(0) is True
    assert check(100) is True
    assert check(50) is True
    assert check(-0.001) is False
    assert check(100.001) is False


@pytest.mark.parametrize("value", [math.inf, -math.inf, math.nan])
def test_tg55_c8_between_rejects_what_is_not_finite_even_in_an_open_range(
    value: float,
) -> None:
    assert _between(-math.inf, math.inf)(value) is False
    assert _between(0, 100)(value) is False


def test_tg55_c8_from_to_below_keeps_the_low_edge_and_drops_the_high_one() -> None:
    check = _from_to_below(0, 360)

    assert check(0) is True
    assert check(359.9) is True
    assert check(360) is False
    assert check(-0.001) is False


@pytest.mark.parametrize("value", [math.inf, -math.inf, math.nan])
def test_tg55_c8_from_to_below_rejects_what_is_not_finite(value: float) -> None:
    assert _from_to_below(-math.inf, math.inf)(value) is False


def test_tg55_c8_one_of_accepts_only_the_listed_values() -> None:
    check = _one_of("perigee", "apogee")

    assert check("perigee") is True
    assert check("apogee") is True
    assert check("Perigee") is False
    assert check("") is False


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (timedelta(0), True),
        (timedelta(seconds=104), True),
        (timedelta(seconds=-1), False),
        ("PT0S", True),
        ("PT1M44S", True),
        ("-PT1S", False),
        ("not a duration", False),
        ("", False),
    ],
)
def test_tg55_c8_a_duration_is_not_negative_when_it_parses_and_is_at_least_zero(
    value: Any, expected: bool
) -> None:
    assert _not_negative_duration(value) is expected


def test_tg55_c8_a_duration_that_is_not_a_duration_is_discarded_not_raised() -> None:
    local = SolarEclipseLocal.model_validate({"duration": "not a duration"})

    assert local.duration is None
