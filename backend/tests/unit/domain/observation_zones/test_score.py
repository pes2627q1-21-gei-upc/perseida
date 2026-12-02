"""Recommendation score and order of the observation zones (TG-71)."""

import uuid

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.observation_zones.models import (
    ObservationZone,
    RecommendedZone,
    ZoneDistance,
    rank_zones,
    recommendation_score,
)
from app.domain.shared.location import Location

clouds = st.integers(min_value=0, max_value=100)
bortles = st.integers(min_value=1, max_value=9)
radii = st.floats(min_value=0.001, max_value=500, allow_nan=False)


@st.composite
def distance_and_radius(draw: st.DrawFn) -> tuple[float, float]:
    radius = draw(radii)
    distance = draw(st.floats(min_value=0, max_value=radius, allow_nan=False))
    return distance, radius


def _zone(
    name: str = "Montsec", bortle_class: int = 2, **ids: uuid.UUID
) -> ObservationZone:
    return ObservationZone(
        id=ids.get("id", uuid.uuid7()),
        name=name,
        location=Location(latitude=42.05, longitude=0.73),
        bortle_class=bortle_class,
    )


def test_tg71_c2_the_best_conditions_score_100() -> None:
    assert (
        recommendation_score(
            cloud_coverage=0, bortle_class=1, distance_km=0, radius_km=100
        )
        == 100
    )


def test_tg71_c2_the_worst_conditions_score_0() -> None:
    assert (
        recommendation_score(
            cloud_coverage=100, bortle_class=9, distance_km=100, radius_km=100
        )
        == 0
    )


@pytest.mark.parametrize(
    ("cloud_coverage", "bortle_class", "distance_km", "radius_km", "score"),
    [
        # 0.50 * 80 + 0.35 * 87.5 + 0.15 * 75 = 40 + 30.625 + 11.25 = 81.875
        (20, 2, 25, 100, 82),
        # 0.50 * 50 + 0.35 * 50 + 0.15 * 50 = 50
        (50, 5, 50, 100, 50),
        # 0.50 * 100 + 0.35 * 0 + 0.15 * 0 = 50
        (0, 9, 10, 10, 50),
        # 0.50 * 25 + 0.35 * 0 + 0.15 * 0 = 12.5: half up, not to the even 12
        (75, 9, 10, 10, 13),
    ],
)
def test_tg71_c2_the_score_follows_the_formula_rounding_half_up(
    cloud_coverage: int,
    bortle_class: int,
    distance_km: float,
    radius_km: float,
    score: int,
) -> None:
    assert (
        recommendation_score(
            cloud_coverage=cloud_coverage,
            bortle_class=bortle_class,
            distance_km=distance_km,
            radius_km=radius_km,
        )
        == score
    )


def test_tg71_c2_a_distance_rounded_past_the_radius_is_kept_in_0_to_100() -> None:
    # PostGIS may measure a zone at the edge a hair beyond the radius.
    assert (
        recommendation_score(
            cloud_coverage=100, bortle_class=9, distance_km=100.0001, radius_km=100
        )
        == 0
    )


@given(clouds, bortles, distance_and_radius())
def test_tg71_c2_the_score_is_an_integer_from_0_to_100(
    cloud_coverage: int, bortle_class: int, place: tuple[float, float]
) -> None:
    distance_km, radius_km = place
    score = recommendation_score(
        cloud_coverage=cloud_coverage,
        bortle_class=bortle_class,
        distance_km=distance_km,
        radius_km=radius_km,
    )

    assert type(score) is int
    assert 0 <= score <= 100


@given(clouds, clouds, bortles, distance_and_radius())
def test_tg71_c2_more_clouds_never_raise_the_score(
    a: int, b: int, bortle_class: int, place: tuple[float, float]
) -> None:
    distance_km, radius_km = place
    fewer, more = sorted((a, b))

    def score(cloud_coverage: int) -> int:
        return recommendation_score(
            cloud_coverage=cloud_coverage,
            bortle_class=bortle_class,
            distance_km=distance_km,
            radius_km=radius_km,
        )

    assert score(more) <= score(fewer)


@given(clouds, bortles, bortles, distance_and_radius())
def test_tg71_c2_more_light_pollution_never_raises_the_score(
    cloud_coverage: int, a: int, b: int, place: tuple[float, float]
) -> None:
    distance_km, radius_km = place
    darker, brighter = sorted((a, b))

    def score(bortle_class: int) -> int:
        return recommendation_score(
            cloud_coverage=cloud_coverage,
            bortle_class=bortle_class,
            distance_km=distance_km,
            radius_km=radius_km,
        )

    assert score(brighter) <= score(darker)


@given(clouds, bortles, radii, st.data())
def test_tg71_c2_a_farther_zone_never_scores_higher(
    cloud_coverage: int, bortle_class: int, radius_km: float, data: st.DataObject
) -> None:
    distances = st.floats(min_value=0, max_value=radius_km, allow_nan=False)
    nearer, farther = sorted((data.draw(distances), data.draw(distances)))

    def score(distance_km: float) -> int:
        return recommendation_score(
            cloud_coverage=cloud_coverage,
            bortle_class=bortle_class,
            distance_km=distance_km,
            radius_km=radius_km,
        )

    assert score(farther) <= score(nearer)


def test_tg71_c1_a_recommended_zone_carries_its_conditions_and_score() -> None:
    zone = _zone(bortle_class=2)

    recommended = RecommendedZone.of(
        ZoneDistance(zone=zone, distance_km=25), cloud_coverage=20, radius_km=100
    )

    assert recommended.zone == zone
    assert recommended.distance_km == 25
    assert recommended.cloud_coverage == 20
    assert recommended.recommendation_score == 82


def test_tg71_c1_zones_are_ranked_by_score_then_distance_then_id() -> None:
    first_id, second_id = sorted([uuid.uuid7(), uuid.uuid7()])
    best = RecommendedZone.of(
        ZoneDistance(zone=_zone("Best", 1), distance_km=50),
        cloud_coverage=0,
        radius_km=100,
    )
    near = RecommendedZone.of(
        ZoneDistance(zone=_zone("Near", 5), distance_km=10),
        cloud_coverage=50,
        radius_km=100,
    )
    tie_a = RecommendedZone.of(
        ZoneDistance(zone=_zone("Tie A", 5, id=first_id), distance_km=12),
        cloud_coverage=50,
        radius_km=100,
    )
    tie_b = RecommendedZone.of(
        ZoneDistance(zone=_zone("Tie B", 5, id=second_id), distance_km=12),
        cloud_coverage=50,
        radius_km=100,
    )
    assert near.recommendation_score == tie_a.recommendation_score

    ranked = rank_zones([tie_b, near, tie_a, best])

    assert [item.zone.name for item in ranked] == ["Best", "Near", "Tie A", "Tie B"]
