"""Close approaches and impact risk of near-Earth asteroids (TG-54)."""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.domain.asteroids.models import (
    AU_KM,
    LUNAR_DISTANCE_KM,
    AsteroidDetail,
    CloseApproach,
    ImpactRisk,
    with_risks,
)

DEC_4 = datetime(2026, 12, 4, 23, 0, tzinfo=UTC)
DEC_13 = datetime(2026, 12, 13, 13, 41, tzinfo=UTC)


def _approach(
    designation: str = "2026 WZ4",
    approach_at: datetime = DEC_4,
    distance_au: float = 0.0013,
    **overrides: object,
) -> CloseApproach:
    values: dict[str, object] = {
        "designation": designation,
        "approach_at": approach_at,
        "distance_au": distance_au,
        "distance_min_au": distance_au * 0.9,
        "distance_max_au": distance_au * 1.1,
        "velocity_km_s": 12.15,
        "absolute_magnitude": 27.133,
    }
    values.update(overrides)
    return CloseApproach.model_validate(values)


def _risk(designation: str = "2026 WZ4") -> ImpactRisk:
    return ImpactRisk(
        designation=designation,
        impact_probability=2.952e-06,
        palermo_cumulative=-6.15,
        palermo_max=-6.15,
        torino_max=0,
        potential_impacts=1,
        years="2064-2064",
        diameter_km=0.018,
    )


def test_tg54_c1_the_distances_are_given_in_km_and_lunar_distances() -> None:
    approach = _approach(distance_au=0.01, distance_min_au=0.009, distance_max_au=0.02)

    assert AU_KM == 149_597_870.7
    assert LUNAR_DISTANCE_KM == 384_400
    assert approach.distance_km == pytest.approx(1_495_978.707)
    assert approach.distance_min_km == pytest.approx(1_346_380.8363)
    assert approach.distance_max_km == pytest.approx(2_991_957.414)
    assert approach.distance_lunar == pytest.approx(1_495_978.707 / 384_400)


def test_tg54_c1_an_approach_without_absolute_magnitude_is_valid() -> None:
    assert _approach(absolute_magnitude=None).absolute_magnitude is None


@pytest.mark.parametrize(
    "overrides",
    [
        {"designation": " "},
        {"distance_au": -0.1},
        {"distance_min_au": -0.1},
        {"distance_max_au": -0.1},
        {"velocity_km_s": -1},
        {"approach_at": datetime(2026, 12, 4, 23, 0)},
    ],
    ids=["blank", "distance", "min", "max", "velocity", "naive-date"],
)
def test_tg54_c7_an_unusable_approach_is_rejected(overrides: dict[str, object]) -> None:
    values = _approach().model_dump() | overrides

    with pytest.raises(PydanticValidationError):
        CloseApproach.model_validate(values)


@pytest.mark.parametrize(
    "overrides",
    [
        {"impact_probability": 1.5},
        {"impact_probability": -0.1},
        {"torino_max": 11},
        {"torino_max": -1},
        {"potential_impacts": -1},
        {"diameter_km": -0.1},
    ],
    ids=["ip>1", "ip<0", "torino>10", "torino<0", "impacts", "diameter"],
)
def test_tg54_c7_an_unusable_risk_is_rejected(overrides: dict[str, object]) -> None:
    values = _risk().model_dump() | overrides

    with pytest.raises(PydanticValidationError):
        ImpactRisk.model_validate(values)


def test_tg54_c2_each_approach_carries_the_risk_of_its_object_or_none() -> None:
    risky = _approach("2026 WZ4", DEC_4)
    safe = _approach("2026 QQ8", DEC_13)

    result = with_risks([safe, risky], [_risk("2026 WZ4"), _risk("2011 TO")])

    assert [(item.approach, item.risk) for item in result] == [
        (risky, _risk("2026 WZ4")),
        (safe, None),
    ]


def test_tg54_c1_the_approaches_are_sorted_by_date_then_distance() -> None:
    far = _approach("A", DEC_4, 0.03)
    near = _approach("B", DEC_4, 0.01)
    later = _approach("C", DEC_13, 0.001)

    result = with_risks([later, far, near], [])

    assert [item.approach.designation for item in result] == ["B", "A", "C"]


def test_tg54_c3_the_detail_takes_the_magnitude_and_sorts_the_approaches() -> None:
    first = _approach("99942", DEC_4, absolute_magnitude=19.09)
    second = _approach("99942", DEC_13, absolute_magnitude=19.09)

    detail = AsteroidDetail.of("99942", [second, first], [_risk("99942")])

    assert detail.designation == "99942"
    assert detail.absolute_magnitude == 19.09
    assert detail.risk == _risk("99942")
    assert detail.approaches == [first, second]


def test_tg54_c3_a_known_object_without_approaches_has_an_empty_detail() -> None:
    detail = AsteroidDetail.of("2011 TO", [], [])

    assert detail.absolute_magnitude is None
    assert detail.risk is None
    assert detail.approaches == []


def test_tg54_c3_the_detail_uses_the_designation_jpl_gives_back() -> None:
    # CAD accepts " 2024 YR4"; Sentry knows it as "2024 YR4" (review of PR #205).
    approach = _approach("2024 YR4", DEC_4)

    detail = AsteroidDetail.of(" 2024 YR4 ", [approach], [_risk("2024 YR4")])

    assert detail.designation == "2024 YR4"
    assert detail.risk == _risk("2024 YR4")
