import uuid
from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.minigame.minigame_service import MinigameService
from app.domain.shared.ports import ActivityLog
from app.infrastructure.achievements.dependencies import get_achievement_service
from app.infrastructure.chat.dependencies import ChatSettingsDep
from app.infrastructure.chat.rate_limiter import RedisSendRateLimiter
from app.infrastructure.direct_chat.dependencies import get_direct_chat_service
from app.infrastructure.minigame.announcer import DirectChatChallengeAnnouncer
from app.infrastructure.minigame.audience import SqlChallengeAudience
from app.infrastructure.minigame.repository import SqlChallengeRepository
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.users.repository import SqlUserRepository

# Each challenge posts a message and sends a push: a few in a row are enough
# (review of PR #279).
CHALLENGE_RATE_LIMIT = 5
CHALLENGE_RATE_WINDOW_SECONDS = 600


class DatabaseErrorsActivityLog:
    """``ActivityLog`` whose database connection failures reach the service as
    ``ExternalServiceError``: once a challenge or a play is stored, the service
    lets only that error pass (review of PR #279, ADR-0018)."""

    def __init__(self, log: ActivityLog) -> None:
        self._log = log

    async def record(self, user_id: uuid.UUID, activity: str, value: int) -> None:
        with database_errors():
            await self._log.record(user_id, activity, value)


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
        DatabaseErrorsActivityLog(get_achievement_service(conn)),
        announcer=DirectChatChallengeAnnouncer(
            get_direct_chat_service(conn, chat_settings),
            SqlUserRepository(state.session_factory),
        ),
        limiter=RedisSendRateLimiter(
            state.redis,
            CHALLENGE_RATE_LIMIT,
            CHALLENGE_RATE_WINDOW_SECONDS,
            key_prefix="minigame",
        ),
    )


MinigameServiceDep = Annotated[MinigameService, Depends(get_minigame_service)]
