"""Wiring of the minigame service (TG-97, ADR-0017)."""

import uuid
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy.exc import OperationalError

from app.application.minigame.minigame_service import MinigameService
from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.infrastructure.chat.config import ChatSettings
from app.infrastructure.minigame.announcer import DirectChatChallengeAnnouncer
from app.infrastructure.minigame.dependencies import (
    DatabaseErrorsActivityLog,
    get_minigame_service,
)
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


class _UnreachableAchievements:
    async def record(self, user_id: uuid.UUID, activity: str, value: int) -> None:
        raise OperationalError("SELECT", {}, OSError("connection refused"))


async def test_the_achievements_report_an_unreachable_database_as_unavailable() -> (
    None
):
    # Review of PR #279: after storing, the service only lets ExternalServiceError
    # pass, so the achievements repositories' driver errors are mapped (ADR-0018).
    log = DatabaseErrorsActivityLog(_UnreachableAchievements())

    with pytest.raises(ExternalServiceError) as error:
        await log.record(uuid.uuid7(), "minigame_played", 1)

    assert error.value.code == DATABASE_UNAVAILABLE


def test_the_service_reports_to_the_achievements_through_the_mapping() -> None:
    state = SimpleNamespace(
        minigame_bank=FakeQuestionBank([]),
        session_factory=object(),
        redis=object(),
        push_service=object(),
    )
    conn: Any = SimpleNamespace(app=SimpleNamespace(state=state))

    service = get_minigame_service(conn, ChatSettings())

    assert isinstance(service._activity_log, DatabaseErrorsActivityLog)  # noqa: SLF001
    assert service._limiter is not None  # noqa: SLF001
