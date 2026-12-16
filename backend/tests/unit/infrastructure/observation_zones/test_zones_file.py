"""TG-70 criteri 5: the initial observation zones live in an editable JSON file
that the loader validates with the domain."""

import json
import uuid
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.domain.observation_zones.errors import OBSERVATION_ZONE_BORTLE_INVALID
from app.domain.shared.errors import ValidationError as DomainValidationError
from app.infrastructure.observation_zones import load_zones
from app.infrastructure.observation_zones.load_zones import read_zones

ZONES = (
    Path(__file__).resolve().parents[4]
    / "app"
    / "infrastructure"
    / "observation_zones"
    / "zones.json"
)
# Bounding box of Catalonia.
LATITUDES = (40.5, 42.9)
LONGITUDES = (0.15, 3.35)


def test_tg70_c5_the_file_has_the_nine_zones() -> None:
    assert len(read_zones(ZONES)) == 9


def test_tg70_c5_ids_are_unique_uuid7_and_names_are_not_repeated() -> None:
    zones = read_zones(ZONES)

    assert all(zone.id.version == 7 for zone in zones)
    assert len({zone.id for zone in zones}) == len(zones)
    assert len({zone.name for zone in zones}) == len(zones)


def test_tg70_c5_every_zone_documents_an_https_source() -> None:
    entries = json.loads(ZONES.read_text(encoding="utf-8"))

    assert all(entry["source_url"].startswith("https://") for entry in entries)


def test_tg70_c5_every_zone_is_in_catalonia() -> None:
    for zone in read_zones(ZONES):
        assert LATITUDES[0] <= zone.location.latitude <= LATITUDES[1], zone.name
        assert LONGITUDES[0] <= zone.location.longitude <= LONGITUDES[1], zone.name


def test_tg70_c5_a_zone_out_of_range_fails_the_load(tmp_path: Path) -> None:
    bad = tmp_path / "zones.json"
    bad.write_text(
        json.dumps(
            [
                {
                    "id": str(uuid.uuid7()),
                    "name": "Nowhere",
                    "latitude": 91,
                    "longitude": 1,
                    "source_url": "https://example.org",
                }
            ]
        ),
        encoding="utf-8",
    )

    with pytest.raises(ValidationError):
        read_zones(bad)


def test_tg69_c1_every_zone_has_a_bortle_class_read_on_the_light_pollution_map() -> (
    None
):
    entries = json.loads(ZONES.read_text(encoding="utf-8"))

    for entry in entries:
        assert type(entry["bortle_class"]) is int, entry["name"]
        assert entry["bortle_source_url"].startswith(
            "https://www.lightpollutionmap.info/"
        ), entry["name"]
    assert all(1 <= zone.bortle_class <= 9 for zone in read_zones(ZONES))


def test_tg69_c1_a_zone_with_a_bortle_class_out_of_range_fails_the_load(
    tmp_path: Path,
) -> None:
    bad = tmp_path / "zones.json"
    bad.write_text(
        json.dumps(
            [
                {
                    "id": str(uuid.uuid7()),
                    "name": "Too bright",
                    "latitude": 41.4,
                    "longitude": 2.2,
                    "bortle_class": 10,
                    "source_url": "https://example.org",
                    "bortle_source_url": "https://www.lightpollutionmap.info/",
                }
            ]
        ),
        encoding="utf-8",
    )

    with pytest.raises(DomainValidationError) as error:
        read_zones(bad)

    assert error.value.code == OBSERVATION_ZONE_BORTLE_INVALID


def test_tg69_c1_the_migration_fills_the_zones_with_the_classes_of_the_file() -> None:
    # The migration cannot read zones.json (it changes); both must agree.
    from tests.integration.test_alembic import bortle_migration

    entries = json.loads(ZONES.read_text(encoding="utf-8"))

    assert {
        entry["id"]: entry["bortle_class"] for entry in entries
    } == bortle_migration().BORTLE_CLASSES


async def test_tg70_c5_main_loads_the_file_in_one_transaction_and_disposes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    events: list[str] = []
    loaded: list[object] = []

    class FakeTransaction:
        async def __aenter__(self) -> str:
            events.append("begin")
            return "connection"

        async def __aexit__(self, *exc: object) -> None:
            events.append("commit")

    class FakeEngine:
        def begin(self) -> FakeTransaction:
            return FakeTransaction()

        async def dispose(self) -> None:
            events.append("dispose")

    async def fake_load(connection: object, zones: list[object]) -> None:
        loaded.extend([connection, len(zones)])

    monkeypatch.setattr(load_zones, "create_async_engine", lambda url: FakeEngine())
    monkeypatch.setattr(load_zones, "load_zones", fake_load)

    await load_zones.main()

    assert loaded == ["connection", 9]
    assert events == ["begin", "commit", "dispose"]
