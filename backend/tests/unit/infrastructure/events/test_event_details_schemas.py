"""Contract of the event sheet DTO (TG-55, criterion 1).

It is a new DTO: ``EventResponse``, the contract shared with Spotwise, does not
change. Each category has its own response, told apart by ``category``.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from pydantic import BaseModel, TypeAdapter, ValidationError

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
    TechnicalData,
)
from app.infrastructure.events.schemas import (
    DETAILS_EXAMPLES,
    EventDetailsResponse,
    LaunchTechnicalDataResponse,
    LunarTechnicalDataResponse,
    MeteorShowerTechnicalDataResponse,
    SolarEclipseLocalResponse,
    SolarEclipseTechnicalDataResponse,
    to_details_response,
)

ADAPTER: TypeAdapter[Any] = TypeAdapter(EventDetailsResponse)
EXPLANATION = Explanation(title="Title", body="Body")


def details(category: EventCategory, data: TechnicalData) -> EventDetails:
    return EventDetails(
        event_id=uuid.uuid7(),
        category=category,
        technical_data=data,
        explanation=EXPLANATION,
    )


def test_tg55_c1_there_is_one_example_per_category() -> None:
    assert {e["category"] for e in DETAILS_EXAMPLES} == {c.value for c in EventCategory}
    assert len(DETAILS_EXAMPLES) == len(EventCategory)


@pytest.mark.parametrize("example", DETAILS_EXAMPLES, ids=lambda e: e["category"])
def test_tg55_c1_each_example_round_trips_unchanged(example: dict[str, Any]) -> None:
    response = ADAPTER.validate_python(example)

    assert ADAPTER.dump_python(response, mode="json") == example


@pytest.mark.parametrize(
    "model",
    [
        LaunchTechnicalDataResponse,
        LunarTechnicalDataResponse,
        MeteorShowerTechnicalDataResponse,
        SolarEclipseTechnicalDataResponse,
        SolarEclipseLocalResponse,
    ],
)
def test_tg55_c1_every_field_is_required_so_an_absent_value_is_null(
    model: type[BaseModel],
) -> None:
    schema = model.model_json_schema()

    assert set(schema["required"]) == set(schema["properties"])


def test_tg55_c1_a_response_with_a_field_of_another_category_is_rejected() -> None:
    example = next(e for e in DETAILS_EXAMPLES if e["category"] == "launch")
    wrong = {**example, "technical_data": {**example["technical_data"], "zhr": 3}}

    with pytest.raises(ValidationError):
        ADAPTER.validate_python(wrong)


def test_tg55_c1_an_unknown_category_is_rejected() -> None:
    example = {**DETAILS_EXAMPLES[0], "category": "comet"}

    with pytest.raises(ValidationError):
        ADAPTER.validate_python(example)


def test_tg55_c1_a_launch_maps_with_nulls_present() -> None:
    domain = details(EventCategory.LAUNCH, LaunchTechnicalData(rocket_name="Falcon 9"))

    response = to_details_response(domain)

    assert response.model_dump(mode="json") == {
        "event_id": str(domain.event_id),
        "category": "launch",
        "technical_data": {
            "rocket_name": "Falcon 9",
            "rocket_family": None,
            "provider": None,
            "status": None,
            "mission_type": None,
            "orbit": None,
            "pad_name": None,
        },
        "explanation": {"title": "Title", "body": "Body"},
    }


def test_tg55_c1_a_lunar_sheet_maps_every_figure() -> None:
    moon = LunarTechnicalData(
        illumination_pct=100.0,
        distance_km=357_000.0,
        angular_diameter_arcmin=33.5,
        apsis="perigee",
        waxing=True,
        eclipse_type="Total",
        umbral_magnitude=1.2,
        penumbral_magnitude=2.3,
    )

    response = to_details_response(details(EventCategory.LUNAR, moon))

    assert response.category == "lunar"
    assert response.technical_data.model_dump() == moon.model_dump()


def test_tg55_c1_a_meteor_shower_maps_peak_and_period_as_iso_dates() -> None:
    shower = MeteorShowerTechnicalData(
        zhr=100,
        peak=date(2026, 8, 13),
        period=ActivityPeriod(start=date(2026, 7, 17), end=date(2026, 8, 24)),
    )

    response = to_details_response(details(EventCategory.METEOR_SHOWER, shower))

    data = response.model_dump(mode="json")["technical_data"]
    assert data["peak"] == "2026-08-13"
    assert data["period"] == {"start": "2026-07-17", "end": "2026-08-24"}
    assert data["radiant_ra"] is None


def test_tg55_c1_the_local_duration_goes_out_in_seconds_and_the_time_in_iso() -> None:
    local = SolarEclipseLocal(
        magnitude=1.03,
        obscuration=1.0,
        duration=timedelta(hours=1, minutes=49, seconds=2.6),
        max_time=datetime(2026, 8, 12, 18, 30, 11, tzinfo=UTC),
    )
    eclipse = SolarEclipseTechnicalData(eclipse_type="total", local=local)

    response = to_details_response(details(EventCategory.SOLAR, eclipse))

    data = response.model_dump(mode="json")["technical_data"]
    assert data["eclipse_type"] == "total"
    assert data["local"]["duration"] == pytest.approx(6542.6)
    assert data["local"]["max_time"] == "2026-08-12T18:30:11Z"


def test_tg55_c1_a_solar_sheet_without_local_view_has_local_null() -> None:
    response = to_details_response(
        details(EventCategory.SOLAR, SolarEclipseTechnicalData(eclipse_type="partial"))
    )

    assert response.model_dump(mode="json")["technical_data"] == {
        "eclipse_type": "partial",
        "local": None,
    }
