"""Wiring of the minigame service (TG-97, ADR-0017)."""

from types import SimpleNamespace
from typing import Any

from app.application.minigame.minigame_service import MinigameService
from app.infrastructure.chat.config import ChatSettings
from app.infrastructure.minigame.announcer import DirectChatChallengeAnnouncer
from app.infrastructure.minigame.dependencies import get_minigame_service
from tests.fakes.minigame import FakeQuestionBank


def test_the_service_uses_the_bank_built_in_the_lifespan_and_the_direct_chat() -> None:
    bank = FakeQuestionBank([])
    state = SimpleNamespace(
        minigame_bank=bank,
        session_factory=object(),
        redis=object(),
        push_service=object(),
    )
    conn: Any = SimpleNamespace(app=SimpleNamespace(state=state))

    service = get_minigame_service(conn, ChatSettings())

    assert isinstance(service, MinigameService)
    assert service._bank is bank  # noqa: SLF001 - the wiring is what is tested
    assert isinstance(service._announcer, DirectChatChallengeAnnouncer)  # noqa: SLF001
