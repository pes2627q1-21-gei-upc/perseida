import threading
from datetime import date, datetime

from app.domain.events.technical_data import (
    Explanation,
    LunarTechnicalData,
    SolarEclipseLocal,
)
from app.domain.shared.language import Language


class FakeLunarCalculator:
    """``LunarCalculator`` that returns ``result`` (or raises ``error``) and
    records the instants and the thread of each call."""

    def __init__(
        self,
        result: LunarTechnicalData | None = None,
        error: Exception | None = None,
    ) -> None:
        self.result = result or LunarTechnicalData()
        self.error = error
        self.calls: list[datetime] = []
        self.threads: list[int] = []

    def compute(self, at: datetime) -> LunarTechnicalData:
        self.calls.append(at)
        self.threads.append(threading.get_ident())
        if self.error is not None:
            raise self.error
        return self.result


class FakeSolarEclipseLocal:
    """``SolarEclipseLocalCircumstances`` that returns ``result`` (or raises
    ``error``) and records each call."""

    def __init__(
        self,
        result: SolarEclipseLocal | None = None,
        error: Exception | None = None,
    ) -> None:
        self.result = result
        self.error = error
        self.calls: list[tuple[date, float, float]] = []

    async def get(
        self, event_date: date, latitude: float, longitude: float
    ) -> SolarEclipseLocal | None:
        self.calls.append((event_date, latitude, longitude))
        if self.error is not None:
            raise self.error
        return self.result


class FakeExplanationCatalog:
    """``ExplanationCatalog`` whose text is made of its key and language, so a
    test sees which key was chosen. It records the keys asked."""

    def __init__(self) -> None:
        self.asked: list[tuple[str, Language]] = []

    def get(self, key: str, language: Language) -> Explanation:
        self.asked.append((key, language))
        return Explanation(title=f"title {key} {language}", body=f"body {key}")
