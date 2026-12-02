"""Figures of the meteor showers, looked up by the title of their event.

An ``AstronomicalEvent`` does not carry the ``external_id`` the catalog keys
its showers by, but its title is the catalog's ("Perseids 2026") and unique
per shower and year, so the title is the lookup key.
"""

from app.domain.events.technical_data import MeteorShowerTechnicalData
from app.infrastructure.events.meteor_catalog import MeteorShowerCatalogSource


class CatalogMeteorShowers:
    """``MeteorShowerCatalog`` over the catalog file, read once."""

    def __init__(self, source: MeteorShowerCatalogSource) -> None:
        self._source = source
        self._by_title: dict[str, MeteorShowerTechnicalData] | None = None

    async def technical_data_of(self, title: str) -> MeteorShowerTechnicalData | None:
        if self._by_title is None:
            self._by_title = await self._load()
        return self._by_title.get(title)

    async def _load(self) -> dict[str, MeteorShowerTechnicalData]:
        data = await self._source.technical_data()
        drafts = await self._source.fetch()
        return {
            draft.title: data[draft.external_id]
            for draft in drafts
            if draft.external_id in data
        }
