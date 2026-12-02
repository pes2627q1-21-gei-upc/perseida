from typing import Protocol

from app.domain.asteroids.models import CloseApproach, ImpactRisk


class CloseApproachSource(Protocol):
    """Close approaches of near-Earth objects (JPL CNEOS CAD, TG-54)."""

    async def upcoming(self, days: int, max_distance_au: float) -> list[CloseApproach]:
        """The approaches from now to ``days`` days at ``max_distance_au`` or less,
        with a single call.

        Raises:
            ExternalServiceError: ASTEROID_DATA_UNAVAILABLE.
        """
        ...

    async def of(
        self, designation: str, years: int, max_distance_au: float
    ) -> list[CloseApproach]:
        """The approaches of one object from now to ``years`` years.

        Raises:
            NotFoundError: ASTEROID_NOT_FOUND if the designation is unknown.
            ExternalServiceError: ASTEROID_DATA_UNAVAILABLE.
        """
        ...


class ImpactRiskSource(Protocol):
    """Objects with a non-zero impact probability (JPL Sentry, TG-54)."""

    async def risks(self) -> list[ImpactRisk]:
        """Every listed object, with a single call.

        Raises:
            ExternalServiceError: ASTEROID_DATA_UNAVAILABLE.
        """
        ...
