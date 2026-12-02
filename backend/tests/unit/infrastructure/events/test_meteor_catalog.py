"""MeteorShowerCatalogSource: the catalog of the main meteor showers of 2026
and 2027, taken from Table 5 of the IMO Meteor Shower Calendars."""

import json
import logging
from datetime import UTC, date, datetime
from pathlib import Path

import pytest

from app.domain.events.models import EventCategory, EventSourceName
from app.domain.events.technical_data import ActivityPeriod, MeteorShowerTechnicalData
from app.infrastructure.events.meteor_catalog import (
    CATALOG_PATH,
    MeteorShowerCatalogSource,
)

MAIN_SHOWERS = {"QUA", "LYR", "ETA", "SDA", "PER", "ORI", "LEO", "GEM", "URS"}


async def test_tg50_c3_has_the_nine_main_showers_of_2026_and_2027() -> None:
    drafts = await MeteorShowerCatalogSource().fetch()

    ids = {draft.external_id for draft in drafts}
    assert ids == {f"{code}-{year}" for code in MAIN_SHOWERS for year in (2026, 2027)}


async def test_tg50_c3_a_shower_spans_its_whole_activity_period() -> None:
    drafts = await MeteorShowerCatalogSource().fetch()

    [perseids] = [d for d in drafts if d.external_id == "PER-2026"]
    assert perseids.title == "Perseids 2026"
    assert perseids.starts_at == datetime(2026, 7, 17, tzinfo=UTC)
    assert perseids.ends_at == datetime(2026, 8, 24, 23, 59, 59, tzinfo=UTC)
    assert "13 August 2026" in perseids.summary
    assert "100" in perseids.summary
    assert perseids.source is EventSourceName.CATALOG
    assert perseids.category is EventCategory.METEOR_SHOWER
    assert perseids.location is None
    assert perseids.source_url == "https://www.imo.net/files/meteor-shower/cal2026.pdf"


async def test_tg50_c3_a_shower_can_start_the_year_before() -> None:
    drafts = await MeteorShowerCatalogSource().fetch()

    [quadrantids] = [d for d in drafts if d.external_id == "QUA-2027"]
    assert quadrantids.starts_at == datetime(2026, 12, 28, tzinfo=UTC)
    assert quadrantids.ends_at == datetime(2027, 1, 12, 23, 59, 59, tzinfo=UTC)
    assert "4 January 2027" in quadrantids.summary


async def test_tg50_c3_discards_and_logs_an_incomplete_entry(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    entries = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    entries[0]["end"] = "2020-01-01"
    del entries[1]["peak"]
    catalog = tmp_path / "showers.json"
    catalog.write_text(json.dumps(entries), encoding="utf-8")

    with caplog.at_level(logging.WARNING):
        drafts = await MeteorShowerCatalogSource(catalog).fetch()

    assert len(drafts) == len(entries) - 2
    assert caplog.text.count("Discarded") == 2


def test_tg50_c5_the_catalog_stays_fresh_for_a_day() -> None:
    source = MeteorShowerCatalogSource()

    assert source.name is EventSourceName.CATALOG
    assert source.ttl_seconds == 24 * 3600


async def test_tg55_every_entry_has_its_technical_data_in_range() -> None:
    data = await MeteorShowerCatalogSource().technical_data()

    assert set(data) == {f"{c}-{y}" for c in MAIN_SHOWERS for y in (2026, 2027)}
    for external_id, shower in data.items():
        assert shower.radiant_constellation, external_id
        assert shower.radiant_ra is not None, external_id
        assert 0 <= shower.radiant_ra < 360, external_id
        assert shower.radiant_dec is not None, external_id
        assert -90 <= shower.radiant_dec <= 90, external_id
        assert shower.entry_velocity_km_s is not None, external_id
        assert shower.entry_velocity_km_s > 0, external_id
        assert shower.population_index is not None, external_id
        assert shower.population_index > 0, external_id


async def test_tg55_the_perseids_technical_data() -> None:
    data = await MeteorShowerCatalogSource().technical_data()

    perseids = data["PER-2026"]
    assert perseids.radiant_constellation == "Per"
    assert perseids.zhr == 100
    assert perseids.peak is not None
    assert perseids.peak.isoformat() == "2026-08-13"
    assert perseids.period is not None
    assert perseids.period.start.isoformat() == "2026-07-17"


async def test_tg55_every_draft_carries_the_validated_technical_data_of_its_entry() -> None:
    drafts = await MeteorShowerCatalogSource().fetch()
    entries = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))

    assert len(drafts) == len(entries) == 18
    by_id = {draft.external_id: draft for draft in drafts}
    for entry in entries:
        draft = by_id[f"{entry['code']}-{entry['year']}"]
        assert draft.technical_data is not None
        data = MeteorShowerTechnicalData.model_validate(draft.technical_data)
        assert data.zhr == entry["zhr"]
        assert data.peak == date.fromisoformat(entry["peak"])
        assert data.period == ActivityPeriod(
            start=date.fromisoformat(entry["start"]),
            end=date.fromisoformat(entry["end"]),
        )
        assert data.radiant_constellation == entry["radiant_constellation"]
        assert data.radiant_ra == entry["radiant_ra_deg"]
        assert data.radiant_dec == entry["radiant_dec_deg"]
        assert data.entry_velocity_km_s == entry["entry_velocity_km_s"]
        assert data.population_index == entry["population_index"]
        assert draft.technical_data["peak"] == entry["peak"]
