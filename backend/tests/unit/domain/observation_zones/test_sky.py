"""Light pollution, cloud forecast and observation time of the zones (TG-69)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.domain.observation_zones.errors import (
    OBSERVATION_TIME_OUT_OF_RANGE,
    OBSERVATION_ZONE_BORTLE_INVALID,
)
from app.domain.observation_zones.models import (
    CloudForecast,
    HourlyCloudCover,
    LightPollution,
    ObservationZone,
    check_observation_time,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.location import Location

NOW = datetime(2026, 12, 1, 18, 25, tzinfo=UTC)


@pytest.mark.parametrize(
    ("bortle_class", "level"),
    [
        (1, LightPollution.LOW),
        (3, LightPollution.LOW),
        (4, LightPollution.MEDIUM),
        (5, LightPollution.MEDIUM),
        (6, LightPollution.HIGH),
        (9, LightPollution.HIGH),
    ],
)
def test_tg69_c1_the_bortle_class_gives_a_closed_light_pollution_level(
    bortle_class: int, level: LightPollution
) -> None:
    zone = ObservationZone.create(
        name="Montsec", latitude=42.05, longitude=0.73, bortle_class=bortle_class
    )

    assert zone.bortle_class == bortle_class
    assert zone.light_pollution is level


def test_tg69_c1_the_levels_are_low_medium_and_high() -> None:
    assert [level.value for level in LightPollution] == ["low", "medium", "high"]


@pytest.mark.parametrize("bortle_class", [0, 10, -1, 2.5, 3.0, "3", True])
def test_tg69_c1_a_bortle_class_out_of_1_to_9_or_not_integer_is_rejected(
    bortle_class: object,
) -> None:
    with pytest.raises(ValidationError) as error:
        ObservationZone.create(
            name="Montsec",
            latitude=42.05,
            longitude=0.73,
            bortle_class=bortle_class,  # type: ignore[arg-type]
        )

    assert error.value.code == OBSERVATION_ZONE_BORTLE_INVALID


def test_tg69_c1_a_zone_built_directly_also_checks_the_bortle_class() -> None:
    # The loader and the repository build the entity without ``create``.
    with pytest.raises(ValidationError) as error:
        ObservationZone(
            id=ObservationZone.create(
                name="A", latitude=0, longitude=0, bortle_class=1
            ).id,
            name="A",
            location=Location(latitude=0, longitude=0),
            bortle_class=10,
        )

    assert error.value.code == OBSERVATION_ZONE_BORTLE_INVALID


def _forecast(*hours: tuple[datetime, int]) -> CloudForecast:
    return CloudForecast(
        location=Location(latitude=42.05, longitude=0.73),
        hours=[HourlyCloudCover(time=time, cloud_cover=cover) for time, cover in hours],
    )


def test_tg69_c2_the_cloud_cover_is_the_one_of_the_nearest_hour() -> None:
    forecast = _forecast(
        (datetime(2026, 12, 1, 18, tzinfo=UTC), 10),
        (datetime(2026, 12, 1, 19, tzinfo=UTC), 80),
    )

    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 18, 29, tzinfo=UTC)) == 10
    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 18, 31, tzinfo=UTC)) == 80
    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 19, tzinfo=UTC)) == 80


def test_tg69_c2_the_nearest_hour_ignores_the_time_zone_of_the_instant() -> None:
    forecast = _forecast((datetime(2026, 12, 1, 18, tzinfo=UTC), 35))
    madrid = datetime.fromisoformat("2026-12-01T19:10:00+01:00")

    assert forecast.cloud_cover_at(madrid) == 35


def test_tg69_c4_an_instant_the_forecast_does_not_cover_gives_none() -> None:
    forecast = _forecast((datetime(2026, 12, 1, 18, tzinfo=UTC), 10))

    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 18, 31, tzinfo=UTC)) is None
    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 17, 29, tzinfo=UTC)) is None
    assert _forecast().cloud_cover_at(NOW) is None


@pytest.mark.parametrize("cloud_cover", [-1, 101])
def test_tg69_c2_a_cloud_cover_out_of_0_to_100_is_rejected(cloud_cover: int) -> None:
    with pytest.raises(ValueError):
        HourlyCloudCover(time=NOW, cloud_cover=cloud_cover)


@pytest.mark.parametrize(
    "at",
    [
        datetime(2026, 12, 1, 18, 0, tzinfo=UTC),  # start of the current hour
        NOW,
        NOW + timedelta(days=15),
    ],
)
def test_tg69_c5_an_instant_from_the_current_hour_to_15_days_is_valid(
    at: datetime,
) -> None:
    check_observation_time(at, now=NOW)


@pytest.mark.parametrize(
    "at",
    [
        datetime(2026, 12, 1, 17, 59, 59, tzinfo=UTC),
        NOW + timedelta(days=15, seconds=1),
        datetime(2026, 12, 1, 19, 0),  # without a time zone
    ],
)
def test_tg69_c5_an_instant_out_of_range_is_rejected(at: datetime) -> None:
    with pytest.raises(ValidationError) as error:
        check_observation_time(at, now=NOW)

    assert error.value.code == OBSERVATION_TIME_OUT_OF_RANGE


def test_tg69_c5_late_in_the_utc_day_the_limit_is_the_last_forecast_hour() -> None:
    # Review of PR #187: Open-Meteo's last hour is 23:00 UTC of day 15, so after
    # 23:30 UTC now + 15 days would be accepted without any forecast.
    late = datetime(2026, 12, 1, 23, 45, tzinfo=UTC)
    last_hour = datetime(2026, 12, 16, 23, tzinfo=UTC)

    check_observation_time(last_hour + timedelta(minutes=30), now=late)
    with pytest.raises(ValidationError) as error:
        check_observation_time(last_hour + timedelta(minutes=30, seconds=1), now=late)

    assert error.value.code == OBSERVATION_TIME_OUT_OF_RANGE


def test_tg69_c2_an_hour_exactly_half_an_hour_away_still_counts() -> None:
    forecast = _forecast((datetime(2026, 12, 1, 18, tzinfo=UTC), 10))

    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 18, 30, tzinfo=UTC)) == 10
    assert forecast.cloud_cover_at(datetime(2026, 12, 1, 17, 30, tzinfo=UTC)) == 10
