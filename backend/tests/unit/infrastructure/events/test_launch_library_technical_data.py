"""Technical data of the launches from Launch Library 2 (TG-55, criterion 3).

``launch_library_2_upcoming_technical.json`` keeps two real launches recorded on
2026-12-02 (``mode=normal``), trimmed to the fields Perseida reads. In 2.3.0 a
rocket configuration has ``families`` (a list), not ``family``. The older
fixture has none of these fields: its launches must stay valid.
"""

import json
import logging
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

from app.domain.events.models import EventDraft
from app.domain.events.technical_data import LaunchTechnicalData
from app.infrastructure.events.launch_library import (
    LAUNCH_LIBRARY_URL,
    LaunchLibraryEventSource,
)

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures"
EMPTY = dict.fromkeys(LaunchTechnicalData.model_fields)


def page(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def technical_page() -> Any:
    return page("launch_library_2_upcoming_technical.json")


@pytest.fixture
async def source() -> AsyncIterator[LaunchLibraryEventSource]:
    async with httpx.AsyncClient() as http:
        yield LaunchLibraryEventSource(http, LAUNCH_LIBRARY_URL, lambda: 0.0)


async def fetch_one(
    source: LaunchLibraryEventSource, mutate: Callable[[dict[str, Any]], None]
) -> EventDraft:
    """The draft of the first real launch after ``mutate`` changed its record."""
    body = technical_page()
    mutate(body["results"][0])
    with respx.mock:
        respx.get(LAUNCH_LIBRARY_URL).respond(json=body)
        drafts = await source.fetch()
    return drafts[0]


@respx.mock
async def test_tg55_c3_stores_the_rocket_provider_status_mission_and_pad(
    source: LaunchLibraryEventSource,
) -> None:
    respx.get(LAUNCH_LIBRARY_URL).respond(json=technical_page())

    kuaizhou, falcon = await source.fetch()

    assert kuaizhou.technical_data == {
        "rocket_name": "Kuaizhou 11",
        "rocket_family": "Kuaizhou",
        "provider": "ExPace",
        "status": "Launch Successful",
        "mission_type": "Technology",
        "orbit": "Low Earth Orbit",
        "pad_name": "Launch Area 95A",
    }
    # Two families (Falcon, Falcon 9): the first, the widest, is the family.
    assert falcon.technical_data == {
        "rocket_name": "Falcon 9",
        "rocket_family": "Falcon",
        "provider": "SpaceX",
        "status": "Go for Launch",
        "mission_type": "Earth Science",
        "orbit": "Low Earth Orbit",
        "pad_name": "Space Launch Complex 40",
    }


@respx.mock
async def test_tg55_c3_the_stored_data_is_the_launch_technical_data_contract(
    source: LaunchLibraryEventSource,
) -> None:
    respx.get(LAUNCH_LIBRARY_URL).respond(json=technical_page())

    drafts = await source.fetch()

    for draft in drafts:
        assert draft.technical_data is not None
        parsed = LaunchTechnicalData.model_validate(draft.technical_data)
        assert parsed.model_dump() == draft.technical_data


@respx.mock
async def test_tg55_c3_still_one_call_with_the_same_query(
    source: LaunchLibraryEventSource,
) -> None:
    route = respx.get(LAUNCH_LIBRARY_URL).respond(json=technical_page())

    await source.fetch()
    await source.fetch()

    assert route.call_count == 1
    assert dict(route.calls[0].request.url.params) == {
        "limit": "100",
        "mode": "normal",
    }


@respx.mock
async def test_tg55_c3_a_launch_without_these_fields_stays_valid_with_nulls(
    source: LaunchLibraryEventSource,
) -> None:
    respx.get(LAUNCH_LIBRARY_URL).respond(json=page("launch_library_2_upcoming.json"))

    drafts = await source.fetch()

    assert len(drafts) == 2
    # The pad name is in the old fixture; the rest is absent.
    assert drafts[0].technical_data == EMPTY | {"pad_name": "Space Launch Complex 4E"}
    assert drafts[1].technical_data == EMPTY | {
        "pad_name": "Launch Area 94 (SLS-2 / 603)"
    }


@pytest.mark.parametrize(
    ("field", "absent"),
    [
        ("status", "status"),
        ("launch_service_provider", "provider"),
        ("rocket", "rocket_name"),
        ("pad", "pad_name"),
    ],
)
async def test_tg55_c3_an_absent_or_null_object_gives_null(
    source: LaunchLibraryEventSource, field: str, absent: str
) -> None:
    draft = await fetch_one(source, lambda record: record.pop(field))

    assert draft.technical_data is not None
    assert draft.technical_data[absent] is None
    assert draft.title.startswith("Kuaizhou 11")


async def test_tg55_c3_a_rocket_without_configuration_gives_null_name_and_family(
    source: LaunchLibraryEventSource,
) -> None:
    draft = await fetch_one(
        source, lambda record: record["rocket"].pop("configuration")
    )

    assert draft.technical_data is not None
    assert draft.technical_data["rocket_name"] is None
    assert draft.technical_data["rocket_family"] is None


async def test_tg55_c3_a_mission_without_type_or_orbit_gives_nulls(
    source: LaunchLibraryEventSource,
) -> None:
    def mutate(record: dict[str, Any]) -> None:
        del record["mission"]["type"]
        record["mission"]["orbit"] = None

    draft = await fetch_one(source, mutate)

    assert draft.technical_data is not None
    assert draft.technical_data["mission_type"] is None
    assert draft.technical_data["orbit"] is None
    assert draft.summary.startswith("2 commercial experiments")


@pytest.mark.parametrize("families", [[], None, [{"id": 1}], ["Kuaizhou"]])
async def test_tg55_c3_a_configuration_without_a_usable_family_gives_null(
    source: LaunchLibraryEventSource, families: Any
) -> None:
    draft = await fetch_one(
        source,
        lambda record: record["rocket"]["configuration"].update(families=families),
    )

    assert draft.technical_data is not None
    assert draft.technical_data["rocket_family"] is None
    assert draft.technical_data["rocket_name"] == "Kuaizhou 11"


@pytest.mark.parametrize("broken", ["Go", 7, [], {"name": 5}, {"name": "  "}])
async def test_tg55_c8_a_badly_shaped_field_gives_null_warns_and_keeps_the_launch(
    source: LaunchLibraryEventSource, broken: Any, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(
        logging.WARNING, logger="app.infrastructure.events.launch_library"
    ):
        draft = await fetch_one(source, lambda record: record.update(status=broken))

    assert draft.technical_data is not None
    assert draft.technical_data["status"] is None
    assert draft.technical_data["provider"] == "ExPace"
    assert technical_page()["results"][0]["id"] in caplog.text
    assert "status" in caplog.text


async def test_tg55_c8_a_family_with_an_unusable_shape_warns_and_keeps_the_launch(
    source: LaunchLibraryEventSource, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(
        logging.WARNING, logger="app.infrastructure.events.launch_library"
    ):
        draft = await fetch_one(
            source,
            lambda record: record["rocket"]["configuration"].update(families=["x"]),
        )

    assert draft.technical_data is not None
    assert draft.technical_data["rocket_family"] is None
    assert technical_page()["results"][0]["id"] in caplog.text
    assert "rocket_family" in caplog.text


async def test_tg55_c3_text_with_nul_is_discarded_with_a_warning(
    source: LaunchLibraryEventSource, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(
        logging.WARNING, logger="app.infrastructure.events.launch_library"
    ):
        draft = await fetch_one(
            source, lambda record: record["mission"].update(type="Tech\x00nology")
        )

    assert draft.technical_data is not None
    assert draft.technical_data["mission_type"] is None
    assert draft.title.startswith("Kuaizhou 11")
    assert technical_page()["results"][0]["id"] in caplog.text
    assert "mission_type" in caplog.text


async def test_tg55_c3_the_text_is_stripped(
    source: LaunchLibraryEventSource,
) -> None:
    draft = await fetch_one(
        source, lambda record: record["pad"].update(name="  Launch Area 95A \n")
    )

    assert draft.technical_data is not None
    assert draft.technical_data["pad_name"] == "Launch Area 95A"


@pytest.mark.parametrize(
    ("update", "key"),
    [
        (lambda r, v: r["rocket"]["configuration"].update(name=v), "rocket_name"),
        (
            lambda r, v: r["rocket"]["configuration"]["families"][0].update(name=v),
            "rocket_family",
        ),
        (lambda r, v: r["launch_service_provider"].update(name=v), "provider"),
        (lambda r, v: r["status"].update(name=v), "status"),
        (lambda r, v: r["mission"].update(type=v), "mission_type"),
        (lambda r, v: r["mission"]["orbit"].update(name=v), "orbit"),
        (lambda r, v: r["pad"].update(name=v), "pad_name"),
    ],
)
async def test_tg55_each_stored_text_is_capped_at_200_characters(
    source: LaunchLibraryEventSource, update: Callable[[Any, str], None], key: str
) -> None:
    draft = await fetch_one(source, lambda record: update(record, "  " + "x" * 250))

    assert draft.technical_data is not None
    assert draft.technical_data[key] == "x" * 200
