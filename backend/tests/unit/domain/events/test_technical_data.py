"""Technical data value objects of an event (TG-55, criteria 2-4 and 8).

Absent fields are None; a value out of range is discarded to None with a
warning and never raises (ADR-0022).
"""

import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from pydantic import BaseModel
from pydantic import ValidationError as PydanticValidationError

from app.domain.events.errors import EventDetailsCategoryMismatchError
from app.domain.events.models import EventCategory
from app.domain.events.technical_data import (
    ActivityPeriod,
    EventDetails,
    Explanation,
    LaunchTechnicalData,
    LunarTechnicalData,
    MeteorShowerTechnicalData,
    SolarEclipseLocal,
    SolarEclipseTechnicalData,
)
from app.domain.shared.errors import DomainError

LOGGER = "app.domain.events.technical_data"
EVENT_ID = uuid.UUID("01a1bd9a-0000-7000-8000-000000000001")
MAX_TIME = datetime(2026, 8, 12, 17, 46, tzinfo=UTC)


@pytest.mark.parametrize(
    "data",
    [
        LaunchTechnicalData(),
        LunarTechnicalData(),
        MeteorShowerTechnicalData(),
        SolarEclipseTechnicalData(),
        SolarEclipseLocal(),
    ],
)
def test_tg55_c2_every_field_is_optional_and_absent_means_none(
    data: BaseModel,
) -> None:
    assert all(value is None for value in data.model_dump().values())


def test_tg55_c2_launch_data_keeps_what_the_source_gives() -> None:
    data = LaunchTechnicalData(
        rocket_name="Falcon 9 Block 5",
        rocket_family="Falcon",
        provider="SpaceX",
        status="Go",
        mission_type="Communications",
        orbit="Low Earth Orbit",
        pad_name="SLC-40",
    )

    assert data.rocket_name == "Falcon 9 Block 5"
    assert data.pad_name == "SLC-40"


def test_tg55_c4_lunar_data_keeps_valid_values() -> None:
    data = LunarTechnicalData(
        illumination_pct=100,
        distance_km=356_400.5,
        angular_diameter_arcmin=33.5,
        apsis="perigee",
        eclipse_type="total",
        umbral_magnitude=1.2,
        penumbral_magnitude=2.3,
    )

    assert data.illumination_pct == 100
    assert data.apsis == "perigee"
    assert data.umbral_magnitude == 1.2


@pytest.mark.parametrize("value", [0, 50.5, 100])
def test_tg55_c8_illumination_bounds_are_inclusive(value: float) -> None:
    assert LunarTechnicalData(illumination_pct=value).illumination_pct == value


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("illumination_pct", -0.1),
        ("illumination_pct", 100.1),
        ("illumination_pct", float("nan")),
        ("distance_km", -1),
        ("distance_km", 0),
        ("angular_diameter_arcmin", -5),
        ("apsis", "middle"),
        ("umbral_magnitude", float("inf")),
        ("penumbral_magnitude", float("nan")),
    ],
)
def test_tg55_c8_lunar_values_out_of_range_are_discarded_with_a_warning(
    field: str, value: Any, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.WARNING, logger=LOGGER):
        data = LunarTechnicalData(**{field: value})

    assert getattr(data, field) is None
    assert len(caplog.records) == 1
    assert field in caplog.records[0].getMessage()


def test_tg55_c8_a_discarded_value_does_not_affect_the_valid_ones(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.WARNING, logger=LOGGER):
        data = LunarTechnicalData(illumination_pct=140, distance_km=384_400)

    assert data.illumination_pct is None
    assert data.distance_km == 384_400
    assert len(caplog.records) == 1


def test_tg55_c8_valid_values_log_nothing(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.WARNING, logger=LOGGER):
        LunarTechnicalData(illumination_pct=50, distance_km=384_400)

    assert caplog.records == []


def test_tg55_c5_meteor_shower_data_keeps_valid_values() -> None:
    period = ActivityPeriod(start=date(2026, 7, 17), end=date(2026, 8, 24))

    data = MeteorShowerTechnicalData(
        zhr=100,
        peak=date(2026, 8, 12),
        period=period,
        radiant_constellation="Perseus",
        radiant_ra=48.0,
        radiant_dec=58.0,
        entry_velocity_km_s=59,
        population_index=2.2,
    )

    assert data.period == period
    assert data.radiant_dec == 58.0


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("zhr", -1),
        ("radiant_ra", -0.5),
        ("radiant_ra", 360),
        ("radiant_dec", -90.5),
        ("radiant_dec", 91),
        ("entry_velocity_km_s", 0),
        ("entry_velocity_km_s", -3),
        ("population_index", 0),
    ],
)
def test_tg55_c8_meteor_values_out_of_range_are_discarded(
    field: str, value: float, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.WARNING, logger=LOGGER):
        data = MeteorShowerTechnicalData(**{field: value})

    assert getattr(data, field) is None
    assert len(caplog.records) == 1


def test_tg55_c5_the_activity_period_cannot_end_before_it_starts() -> None:
    with pytest.raises(PydanticValidationError):
        ActivityPeriod(start=date(2026, 8, 24), end=date(2026, 7, 17))


def test_tg55_c6_a_solar_eclipse_keeps_its_type_and_local_circumstances() -> None:
    local = SolarEclipseLocal(
        magnitude=1.03,
        obscuration=1.0,
        duration=timedelta(minutes=1, seconds=44),
        max_time=MAX_TIME,
    )

    data = SolarEclipseTechnicalData(eclipse_type="total", local=local)

    assert data.eclipse_type == "total"
    assert data.local == local


def test_tg55_c8_an_unknown_solar_eclipse_type_is_discarded(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.WARNING, logger=LOGGER):
        data = SolarEclipseTechnicalData(eclipse_type="spectacular")

    assert data.eclipse_type is None
    assert len(caplog.records) == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("magnitude", -0.1),
        ("magnitude", 2.5),
        ("obscuration", -0.1),
        ("obscuration", 1.1),
        ("duration", timedelta(seconds=-1)),
    ],
)
def test_tg55_c8_local_values_out_of_range_are_discarded(
    field: str, value: Any, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.WARNING, logger=LOGGER):
        local = SolarEclipseLocal(**{field: value})

    assert getattr(local, field) is None
    assert len(caplog.records) == 1


def test_tg55_the_value_objects_are_immutable() -> None:
    data = LunarTechnicalData(illumination_pct=10)

    with pytest.raises(PydanticValidationError):
        data.illumination_pct = 20  # type: ignore[misc]


def test_tg55_c7_an_explanation_needs_a_title_and_a_body() -> None:
    assert Explanation(title="Perigee", body="Closest point.").title == "Perigee"
    with pytest.raises(PydanticValidationError):
        Explanation(title=" ", body="Closest point.")
    with pytest.raises(PydanticValidationError):
        Explanation(title="Perigee", body="")


@pytest.mark.parametrize(
    ("category", "data"),
    [
        (EventCategory.LAUNCH, LaunchTechnicalData(provider="SpaceX")),
        (EventCategory.LUNAR, LunarTechnicalData(illumination_pct=1)),
        (EventCategory.METEOR_SHOWER, MeteorShowerTechnicalData(zhr=100)),
        (EventCategory.SOLAR, SolarEclipseTechnicalData(eclipse_type="partial")),
    ],
)
def test_tg55_c1_event_details_pair_each_category_with_its_data(
    category: EventCategory,
    data: LaunchTechnicalData
    | LunarTechnicalData
    | MeteorShowerTechnicalData
    | SolarEclipseTechnicalData,
) -> None:
    explanation = Explanation(title="T", body="B")

    details = EventDetails(
        event_id=EVENT_ID,
        category=category,
        technical_data=data,
        explanation=explanation,
    )

    assert details.technical_data == data
    assert details.explanation == explanation


def test_tg55_c1_event_details_reject_data_of_another_category() -> None:
    # Only a bug of ours builds it, so it is an internal error, not a DomainError
    # that would answer a 4xx for the client's fault.
    with pytest.raises(EventDetailsCategoryMismatchError) as error:
        EventDetails(
            event_id=EVENT_ID,
            category=EventCategory.LUNAR,
            technical_data=LaunchTechnicalData(),
            explanation=Explanation(title="T", body="B"),
        )

    assert not isinstance(error.value, DomainError)
    assert "lunar" in str(error.value)


def test_tg55_a_local_circumstance_survives_a_json_round_trip() -> None:
    # The JSON of a timedelta is ISO 8601 text: the check must not discard it
    # when the value comes back (cache, API).
    local = SolarEclipseLocal(
        magnitude=1.03, obscuration=1.0, duration=timedelta(minutes=1, seconds=44)
    )

    assert SolarEclipseLocal.model_validate_json(local.model_dump_json()) == local


def test_tg55_a_negative_duration_in_json_is_discarded() -> None:
    local = SolarEclipseLocal.model_validate_json('{"duration": "-PT1S"}')

    assert local.duration is None


@pytest.mark.parametrize("value", [True, False, None])
def test_tg55_lunar_data_keeps_waxing(value: bool | None) -> None:
    assert LunarTechnicalData(waxing=value).waxing is value


def test_tg55_lunar_waxing_is_none_by_default() -> None:
    assert LunarTechnicalData().waxing is None
