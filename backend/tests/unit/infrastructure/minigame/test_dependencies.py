"""Wiring of the minigame service (TG-97, ADR-0017)."""

from types import SimpleNamespace
from typing import Any

from app.application.minigame.minigame_service import MinigameService
from app.infrastructure.minigame.dependencies import get_minigame_service
from tests.fakes.minigame import FakeQuestionBank


def test_the_service_uses_the_bank_built_in_the_lifespan() -> None:
    bank = FakeQuestionBank([])
    state = SimpleNamespace(minigame_bank=bank, session_factory=object())
    conn: Any = SimpleNamespace(app=SimpleNamespace(state=state))

    service = get_minigame_service(conn)

    assert isinstance(service, MinigameService)
    assert service._bank is bank  # noqa: SLF001 - the wiring is what is tested
