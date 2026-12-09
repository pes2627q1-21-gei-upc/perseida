from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.minigame.minigame_service import MinigameService
from app.infrastructure.achievements.dependencies import get_achievement_service
from app.infrastructure.chat.dependencies import ChatSettingsDep
from app.infrastructure.direct_chat.dependencies import get_direct_chat_service
from app.infrastructure.minigame.announcer import DirectChatChallengeAnnouncer
from app.infrastructure.minigame.audience import SqlChallengeAudience
from app.infrastructure.minigame.repository import SqlChallengeRepository
from app.infrastructure.users.repository import SqlUserRepository


def get_minigame_service(
    conn: HTTPConnection, chat_settings: ChatSettingsDep
) -> MinigameService:
    # Light objects over the bank and the session factory built in the lifespan
    # (one bank per process, ADR-0017); the achievements listen to the activity
    # and the direct chat carries the challenge and result messages (TG-97).
    state = conn.app.state
    return MinigameService(
        state.minigame_bank,
        SqlChallengeRepository(state.session_factory),
        SqlChallengeAudience(state.session_factory),
        get_achievement_service(conn),
        announcer=DirectChatChallengeAnnouncer(
            get_direct_chat_service(conn, chat_settings),
            SqlUserRepository(state.session_factory),
        ),
    )


MinigameServiceDep = Annotated[MinigameService, Depends(get_minigame_service)]
