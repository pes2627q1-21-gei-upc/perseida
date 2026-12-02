"""The sheet of an event: technical data and explanation (TG-55)."""

import logging
import threading
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from app.application.events.event_details_service import EventDetailsService
from app.domain.events.models import AstronomicalEvent, EventCategory
from app.domain.events.technical_data import (
    EventDetails,
    LaunchTechnicalData,
    ActivityPeriod,
    LunarTechnicalData,
    MeteorShowerTechnicalData,
    SolarEclipseLocal,
    SolarEclipseTechnicalData,
)
from app.domain.shared.errors import NotFoundError, ValidationError
from app.domain.shared.language import Language
from app.infrastructure.events.explanations import JsonExplanationCatalog
from tests.factories.events import make_event
from tests.fakes.event_details import (
    FakeExplanationCatalog,
    FakeLunarCalculator,
    FakeSolarEclipseLocal,
)
from tests.fakes.events import FakeEventRepository

AT = datetime(2026, 8, 12, 17, 46, tzinfo=UTC)
LOCAL = SolarEclipseLocal(
    magnitude=1.03, obscuration=1.0, duration=timedelta(minutes=1)
)
ECLIPSE_TITLE = "Total Solar Eclipse of 12 August 2026"


class Setup:
    def __init__(self, *events: AstronomicalEvent) -> None:
        self.lunar = FakeLunarCalculator()
        self.solar = FakeSolarEclipseLocal(LOCAL)
        self.explanations = FakeExplanationCatalog()
        self.service = EventDetailsService(
            FakeEventRepository(events),
            self.lunar,
            self.solar,
            self.explanations,
        )


def event(category: EventCategory, title: str, **fields: Any) -> AstronomicalEvent:
    return make_event(AT, category=category, title=title, **fields)


async def test_tg55_c1_an_unknown_event_is_not_found() -> None:
    setup = Setup()

    with pytest.raises(NotFoundError) as error:
        await setup.service.get(uuid.uuid7(), Language.EN)

    assert error.value.code == "EVENT_NOT_FOUND"


async def test_tg55_c1_the_sheet_carries_the_id_category_and_explanation() -> None:
    launch = event(EventCategory.LAUNCH, "Falcon 9 | Starlink")
    setup = Setup(launch)

    details = await setup.service.get(launch.id, Language.CA)

    assert isinstance(details, EventDetails)
    assert details.event_id == launch.id
    assert details.category == EventCategory.LAUNCH
    assert details.explanation.title == "title launch ca"
    assert setup.explanations.asked == [("launch", Language.CA)]


@pytest.mark.parametrize(
    ("category", "title"),
    [
        (EventCategory.LAUNCH, "Falcon 9 | Starlink"),
        (EventCategory.LUNAR, "Full Moon"),
        (EventCategory.METEOR_SHOWER, "Leonids 2026"),
        (EventCategory.SOLAR, ECLIPSE_TITLE),
    ],
)
async def test_tg55_c7_the_explanation_is_curated_never_the_source_title(
    category: EventCategory, title: str
) -> None:
    source = event(category, title)
    setup = Setup(source)
    setup.service = EventDetailsService(
        FakeEventRepository([source]),
        setup.lunar,
        setup.solar,
        JsonExplanationCatalog(),
    )

    details = await setup.service.get(source.id, Language.EN)

    assert title not in (details.explanation.title, details.explanation.body)


# launch


async def test_tg55_c2_launch_data_comes_from_the_stored_json() -> None:
    launch = event(
        EventCategory.LAUNCH,
        "Falcon 9",
        technical_data={"rocket_name": "Falcon 9 Block 5", "orbit": "LEO"},
    )
    setup = Setup(launch)

    details = await setup.service.get(launch.id, Language.EN)

    assert details.technical_data == LaunchTechnicalData(
        rocket_name="Falcon 9 Block 5", orbit="LEO"
    )


async def test_tg55_c2_a_launch_without_stored_data_has_an_empty_sheet() -> None:
    launch = event(EventCategory.LAUNCH, "Falcon 9")
    setup = Setup(launch)

    details = await setup.service.get(launch.id, Language.EN)

    assert details.technical_data == LaunchTechnicalData()


async def test_tg55_c8_launch_data_that_does_not_validate_is_discarded_with_a_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    launch = event(
        EventCategory.LAUNCH, "Falcon 9", technical_data={"rocket_name": ["bad"]}
    )
    setup = Setup(launch)

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(launch.id, Language.EN)

    assert details.technical_data == LaunchTechnicalData()
    assert "Discarded launch technical data" in caplog.text


# lunar


async def test_tg55_c4_lunar_figures_are_computed_at_the_start_of_the_event() -> None:
    moon = LunarTechnicalData(illumination_pct=100.0, distance_km=384400.0)
    full = event(EventCategory.LUNAR, "Full Moon")
    setup = Setup(full)
    setup.lunar.result = moon

    details = await setup.service.get(full.id, Language.EN)

    assert details.technical_data == moon
    assert setup.lunar.calls == [AT]


async def test_tg55_c4_the_moon_is_computed_off_the_event_loop() -> None:
    full = event(EventCategory.LUNAR, "Full Moon")
    setup = Setup(full)

    await setup.service.get(full.id, Language.EN)

    assert len(setup.lunar.threads) == 1
    assert setup.lunar.threads != [threading.get_ident()]


@pytest.mark.parametrize(
    ("title", "key"),
    [
        ("Full Moon", "lunar.full_moon"),
        ("New Moon", "lunar.new_moon"),
        ("Total Lunar Eclipse", "lunar.eclipse.total"),
        ("Partial Lunar Eclipse", "lunar.eclipse.partial"),
        ("Penumbral Lunar Eclipse", "lunar.eclipse.penumbral"),
        ("Something else", "lunar"),
    ],
)
async def test_tg55_c7_the_lunar_explanation_follows_the_kind_of_event(
    title: str, key: str
) -> None:
    moon = event(EventCategory.LUNAR, title)
    setup = Setup(moon)

    await setup.service.get(moon.id, Language.ES)

    assert setup.explanations.asked == [(key, Language.ES)]


async def test_tg55_c7_an_untitled_kind_uses_the_eclipse_the_calculation_found() -> (
    None
):
    moon = event(EventCategory.LUNAR, "Something else")
    setup = Setup(moon)
    setup.lunar.result = LunarTechnicalData(eclipse_type="Total")

    await setup.service.get(moon.id, Language.EN)

    assert setup.explanations.asked == [("lunar.eclipse.total", Language.EN)]


@pytest.mark.parametrize("error", [OSError("ephemeris gone"), ValueError("bad date")])
async def test_tg55_c8_an_expected_lunar_failure_gives_an_empty_sheet_with_a_warning(
    caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    full = event(EventCategory.LUNAR, "Full Moon")
    setup = Setup(full)
    setup.lunar.error = error

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(full.id, Language.EN)

    assert details.technical_data == LunarTechnicalData()
    (record,) = caplog.records
    assert record.levelno == logging.WARNING
    assert record.exc_info is None
    assert "Lunar figures unavailable" in record.getMessage()


async def test_tg55_c8_an_unexpected_lunar_failure_is_logged_with_its_traceback(
    caplog: pytest.LogCaptureFixture,
) -> None:
    full = event(EventCategory.LUNAR, "Full Moon")
    setup = Setup(full)
    setup.lunar.error = RuntimeError("ephemeris broke")

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(full.id, Language.EN)

    assert details.technical_data == LunarTechnicalData()
    (record,) = caplog.records
    assert record.levelno == logging.ERROR
    assert record.exc_info is not None
    assert "Unexpected error" in record.getMessage()


# meteor shower


async def test_tg55_c5_a_meteor_shower_takes_its_data_from_the_stored_event() -> None:
    leonids = MeteorShowerTechnicalData(
        zhr=15,
        peak=date(2026, 11, 17),
        period=ActivityPeriod(start=date(2026, 11, 6), end=date(2026, 11, 30)),
        radiant_constellation="Leo",
    )
    shower = event(
        EventCategory.METEOR_SHOWER,
        "Leonids 2026",
        technical_data=leonids.model_dump(mode="json"),
    )
    setup = Setup(shower)

    details = await setup.service.get(shower.id, Language.EN)

    assert details.technical_data == leonids
    assert setup.explanations.asked == [("meteor_shower", Language.EN)]


async def test_tg55_c5_a_shower_without_stored_data_has_an_empty_sheet() -> None:
    shower = event(EventCategory.METEOR_SHOWER, "Unknown 2026")
    setup = Setup(shower)

    details = await setup.service.get(shower.id, Language.EN)

    assert details.technical_data == MeteorShowerTechnicalData()


async def test_tg55_c8_shower_data_that_does_not_validate_is_discarded_with_a_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    shower = event(
        EventCategory.METEOR_SHOWER, "Leonids 2026", technical_data={"zhr": ["bad"]}
    )
    setup = Setup(shower)

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(shower.id, Language.EN)

    assert details.technical_data == MeteorShowerTechnicalData()
    assert "Discarded" in caplog.text


async def test_tg55_c8_an_unexpected_shower_failure_is_logged_with_its_traceback(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: object, **__: object) -> MeteorShowerTechnicalData:
        raise RuntimeError("boom")

    monkeypatch.setattr(MeteorShowerTechnicalData, "model_validate", broken)
    shower = event(EventCategory.METEOR_SHOWER, "Leonids 2026", technical_data={})
    setup = Setup(shower)

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(shower.id, Language.EN)

    assert details.technical_data == MeteorShowerTechnicalData()
    (record,) = caplog.records
    assert record.levelno == logging.ERROR
    assert record.exc_info is not None


# solar eclipse


@pytest.mark.parametrize(
    ("title", "eclipse_type", "key"),
    [
        (ECLIPSE_TITLE, "total", "solar.total"),
        ("Annular Solar Eclipse of 14 October 2023", "annular", "solar.annular"),
        ("Something Solar Eclipse", None, "solar"),
    ],
)
async def test_tg55_c6_the_eclipse_type_comes_from_the_title(
    title: str, eclipse_type: str | None, key: str
) -> None:
    eclipse = event(EventCategory.SOLAR, title)
    setup = Setup(eclipse)

    details = await setup.service.get(eclipse.id, Language.EN)

    assert isinstance(details.technical_data, SolarEclipseTechnicalData)
    assert details.technical_data.eclipse_type == eclipse_type
    assert setup.explanations.asked == [(key, Language.EN)]


async def test_tg55_c6_with_both_coordinates_the_local_view_is_added() -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)

    details = await setup.service.get(eclipse.id, Language.EN, 42.5, -5.0)

    assert isinstance(details.technical_data, SolarEclipseTechnicalData)
    assert details.technical_data.local == LOCAL
    assert setup.solar.calls == [(date(2026, 8, 12), 42.5, -5.0)]


async def test_tg55_c6_without_coordinates_usno_is_not_asked() -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)

    details = await setup.service.get(eclipse.id, Language.EN)

    assert isinstance(details.technical_data, SolarEclipseTechnicalData)
    assert details.technical_data.local is None
    assert setup.solar.calls == []


async def test_tg55_c6_a_place_at_zero_degrees_counts_as_given() -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)

    await setup.service.get(eclipse.id, Language.EN, 0.0, 0.0)

    assert setup.solar.calls == [(date(2026, 8, 12), 0.0, 0.0)]


@pytest.mark.parametrize(("lat", "lon"), [(42.5, None), (None, -5.0)])
async def test_tg55_c1_only_one_coordinate_is_a_validation_error(
    lat: float | None, lon: float | None
) -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)

    with pytest.raises(ValidationError) as error:
        await setup.service.get(eclipse.id, Language.EN, lat, lon)

    assert error.value.code == "VALIDATION_ERROR"
    assert setup.solar.calls == []


async def test_tg55_c6_usno_without_data_gives_the_sheet_without_local_view() -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)
    setup.solar.result = None

    details = await setup.service.get(eclipse.id, Language.EN, 42.5, -5.0)

    assert details.technical_data == SolarEclipseTechnicalData(eclipse_type="total")


async def test_tg55_c8_a_failing_usno_port_gives_the_sheet_without_local_view() -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)
    setup.solar.error = RuntimeError("boom")

    details = await setup.service.get(eclipse.id, Language.EN, 42.5, -5.0)

    assert isinstance(details.technical_data, SolarEclipseTechnicalData)
    assert details.technical_data.local is None


@pytest.mark.parametrize("error", [OSError("network"), ValueError("bad value")])
async def test_tg55_c8_an_expected_usno_failure_is_a_warning_without_the_place(
    caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)
    setup.solar.error = error

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(eclipse.id, Language.EN, 42.5, -5.0)

    assert isinstance(details.technical_data, SolarEclipseTechnicalData)
    assert details.technical_data.local is None
    (record,) = caplog.records
    assert record.levelno == logging.WARNING
    assert record.exc_info is None
    assert "42.5" not in record.getMessage()
    assert "-5.0" not in record.getMessage()


async def test_tg55_c8_an_unexpected_usno_failure_is_logged_with_its_traceback(
    caplog: pytest.LogCaptureFixture,
) -> None:
    eclipse = event(EventCategory.SOLAR, ECLIPSE_TITLE)
    setup = Setup(eclipse)
    setup.solar.error = RuntimeError("boom")

    with caplog.at_level(logging.WARNING):
        details = await setup.service.get(eclipse.id, Language.EN, 42.5, -5.0)

    assert isinstance(details.technical_data, SolarEclipseTechnicalData)
    assert details.technical_data.local is None
    (record,) = caplog.records
    assert record.levelno == logging.ERROR
    assert record.exc_info is not None
    assert "42.5" not in record.getMessage()
