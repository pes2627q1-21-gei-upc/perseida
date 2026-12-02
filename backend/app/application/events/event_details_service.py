import asyncio
import logging
import uuid

from pydantic import ValidationError as PydanticValidationError

from app.domain.events.eclipse_type import eclipse_type_from_title
from app.domain.events.errors import EVENT_NOT_FOUND
from app.domain.events.models import AstronomicalEvent, EventCategory
from app.domain.events.ports import (
    EventRepository,
    ExplanationCatalog,
    LunarCalculator,
    MeteorShowerCatalog,
    SolarEclipseLocalCircumstances,
)
from app.domain.events.technical_data import (
    EventDetails,
    LaunchTechnicalData,
    LunarTechnicalData,
    MeteorShowerTechnicalData,
    SolarEclipseTechnicalData,
    TechnicalData,
)
from app.domain.shared.errors import NotFoundError, ValidationError
from app.domain.shared.language import Language

logger = logging.getLogger(__name__)

_LUNAR_KEYS = {"full moon": "lunar.full_moon", "new moon": "lunar.new_moon"}


def _lunar_key(title: str, moon: LunarTechnicalData) -> str:
    """Explanation key of a Moon event, from its title (as the Skyfield source
    writes it) or, for another title, from the eclipse the calculation found."""
    lowered = title.strip().lower()
    for phase, key in _LUNAR_KEYS.items():
        if lowered.startswith(phase):
            return key
    if lowered.endswith("lunar eclipse"):
        return f"lunar.eclipse.{lowered.split()[0]}"
    if moon.eclipse_type:
        return f"lunar.eclipse.{moon.eclipse_type.lower()}"
    return "lunar"


class EventDetailsService:
    """The technical data and the explanation of an event (TG-55).

    A source that fails, or a value that does not validate, leaves its part of
    the sheet empty with a warning: the sheet is always answered.
    """

    def __init__(
        self,
        events: EventRepository,
        lunar: LunarCalculator,
        meteor_showers: MeteorShowerCatalog,
        solar_local: SolarEclipseLocalCircumstances,
        explanations: ExplanationCatalog,
    ) -> None:
        self._events = events
        self._lunar = lunar
        self._meteor_showers = meteor_showers
        self._solar_local = solar_local
        self._explanations = explanations

    async def get(
        self,
        event_id: uuid.UUID,
        language: Language,
        latitude: float | None = None,
        longitude: float | None = None,
    ) -> EventDetails:
        """Return the sheet of ``event_id`` with the explanation in ``language``.

        ``latitude`` and ``longitude`` (both or none) add the local view of a
        solar eclipse; they are ignored for any other category.

        Raises:
            ValidationError: only one of ``latitude`` and ``longitude`` is given.
            NotFoundError: ``EVENT_NOT_FOUND`` if the event is not stored.
        """
        if (latitude is None) != (longitude is None):
            raise ValidationError("VALIDATION_ERROR", "Give both lat and lon, or none")
        event = await self._events.get(event_id)
        if event is None:
            raise NotFoundError(EVENT_NOT_FOUND, "Event does not exist")
        data, key = await self._data_and_key(event, latitude, longitude)
        return EventDetails(
            event_id=event.id,
            category=event.category,
            technical_data=data,
            explanation=self._explanations.get(key, language),
        )

    async def _data_and_key(
        self, event: AstronomicalEvent, latitude: float | None, longitude: float | None
    ) -> tuple[TechnicalData, str]:
        match event.category:
            case EventCategory.LAUNCH:
                return _launch(event), "launch"
            case EventCategory.LUNAR:
                moon = await self._moon(event)
                return moon, _lunar_key(event.title, moon)
            case EventCategory.METEOR_SHOWER:
                return await self._shower(event), "meteor_shower"
            case EventCategory.SOLAR:
                return await self._eclipse(event, latitude, longitude)

    async def _moon(self, event: AstronomicalEvent) -> LunarTechnicalData:
        try:
            # CPU-bound (Skyfield): off the event loop.
            return await asyncio.to_thread(self._lunar.compute, event.starts_at)
        except Exception:
            logger.warning("Lunar figures unavailable for %s", event.id, exc_info=True)
            return LunarTechnicalData()

    async def _shower(self, event: AstronomicalEvent) -> MeteorShowerTechnicalData:
        try:
            found = await self._meteor_showers.technical_data_of(event.title)
        except Exception:
            logger.warning("Meteor shower catalog unavailable", exc_info=True)
            return MeteorShowerTechnicalData()
        return found or MeteorShowerTechnicalData()

    async def _eclipse(
        self, event: AstronomicalEvent, latitude: float | None, longitude: float | None
    ) -> tuple[SolarEclipseTechnicalData, str]:
        eclipse_type = eclipse_type_from_title(event.title)
        local = None
        if latitude is not None and longitude is not None:
            try:
                local = await self._solar_local.get(
                    event.starts_at.date(), latitude, longitude
                )
            except Exception:
                logger.warning("Local eclipse view unavailable", exc_info=True)
        key = f"solar.{eclipse_type}" if eclipse_type else "solar"
        return SolarEclipseTechnicalData(eclipse_type=eclipse_type, local=local), key


def _launch(event: AstronomicalEvent) -> LaunchTechnicalData:
    if event.technical_data is None:
        return LaunchTechnicalData()
    try:
        return LaunchTechnicalData.model_validate(event.technical_data)
    except PydanticValidationError:
        logger.warning("Discarded launch technical data of %s", event.id)
        return LaunchTechnicalData()
