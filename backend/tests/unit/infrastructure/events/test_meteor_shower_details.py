"""The meteor shower figures looked up by event title (TG-55, criterion 5)."""

from datetime import date

from app.domain.events.technical_data import MeteorShowerTechnicalData
from app.infrastructure.events.meteor_catalog import MeteorShowerCatalogSource
from app.infrastructure.events.meteor_details import CatalogMeteorShowers


async def test_tg55_c5_a_shower_is_found_by_the_title_of_its_event() -> None:
    catalog = CatalogMeteorShowers(MeteorShowerCatalogSource())

    perseids = await catalog.technical_data_of("Perseids 2026")

    assert perseids is not None
    assert perseids.peak == date(2026, 8, 13)
    assert perseids.zhr == 100
    assert perseids.radiant_constellation == "Per"


async def test_tg55_c5_each_year_of_a_shower_has_its_own_figures() -> None:
    catalog = CatalogMeteorShowers(MeteorShowerCatalogSource())

    first = await catalog.technical_data_of("Perseids 2026")
    second = await catalog.technical_data_of("Perseids 2027")

    assert first is not None and second is not None
    assert first.peak != second.peak


async def test_tg55_c5_an_unknown_title_gives_none() -> None:
    catalog = CatalogMeteorShowers(MeteorShowerCatalogSource())

    assert await catalog.technical_data_of("Perseids 1999") is None


async def test_tg55_c5_the_catalog_file_is_read_once() -> None:
    class Counting(MeteorShowerCatalogSource):
        reads = 0

        async def technical_data(self) -> dict[str, MeteorShowerTechnicalData]:
            Counting.reads += 1
            return await super().technical_data()

    catalog = CatalogMeteorShowers(Counting())

    await catalog.technical_data_of("Perseids 2026")
    await catalog.technical_data_of("Leonids 2026")

    assert Counting.reads == 1
