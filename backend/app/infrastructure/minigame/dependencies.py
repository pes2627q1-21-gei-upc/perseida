from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.minigame.minigame_service import MinigameService
from app.infrastructure.achievements.dependencies import get_achievement_service
from app.infrastructure.minigame.audience import SqlChallengeAudience
from app.infrastructure.minigame.repository import SqlChallengeRepository


def get_minigame_service(conn: HTTPConnection) -> MinigameService:
    # Light objects over the bank and the session factory built in the lifespan
    # (one bank per process, ADR-0017); the achievements listen to the activity.
    state = conn.app.state
    return MinigameService(
        state.minigame_bank,
        SqlChallengeRepository(state.session_factory),
        SqlChallengeAudience(state.session_factory),
        get_achievement_service(conn),
    )


MinigameServiceDep = Annotated[MinigameService, Depends(get_minigame_service)]
