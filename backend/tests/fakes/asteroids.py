import asyncio

from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.domain.asteroids.models import CloseApproach, ImpactRisk
from app.domain.shared.errors import NotFoundError


def _down() -> ExternalServiceError:
    return ExternalServiceError(ASTEROID_DATA_UNAVAILABLE, "JPL is down")


class FakeCloseApproachSource:
    """In-memory ``CloseApproachSource``. ``calls`` records each call;
    ``failing`` makes the next calls raise ASTEROID_DATA_UNAVAILABLE."""

    def __init__(self, approaches: list[CloseApproach]) -> None:
        self.approaches = approaches
        self.calls: list[tuple[object, ...]] = []
        self.failing = False

    async def upcoming(self, days: int, max_distance_au: float) -> list[CloseApproach]:
        self.calls.append(("upcoming", days, max_distance_au))
        # Lets other requests run while it answers, as a real call does.
        await asyncio.sleep(0)
        if self.failing:
            raise _down()
        return list(self.approaches)

    async def of(
        self, designation: str, years: int, max_distance_au: float
    ) -> list[CloseApproach]:
        self.calls.append(("of", designation, years, max_distance_au))
        if self.failing:
            raise _down()
        if designation == "UNKNOWN":
            raise NotFoundError(ASTEROID_NOT_FOUND, "Unknown asteroid designation")
        # JPL ignores the spaces around the designation.
        return [a for a in self.approaches if a.designation == designation.strip()]


class FakeImpactRiskSource:
    """In-memory ``ImpactRiskSource``, with ``calls`` and ``failing``."""

    def __init__(self, risks: list[ImpactRisk]) -> None:
        self.risks_listed = risks
        self.calls = 0
        self.failing = False

    async def risks(self) -> list[ImpactRisk]:
        self.calls += 1
        if self.failing:
            raise _down()
        return list(self.risks_listed)
