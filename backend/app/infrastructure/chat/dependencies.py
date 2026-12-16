from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.chat.chat_image_service import ChatImageService
from app.application.chat.chat_service import ChatService
from app.domain.shared.images import CHAT_IMAGE_FOLDER
from app.infrastructure.achievements.dependencies import get_achievement_service
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.chat.config import ChatSettings
from app.infrastructure.chat.image_uploads import RedisChatImageUploads
from app.infrastructure.chat.rate_limiter import RedisSendRateLimiter
from app.infrastructure.chat.repository import SqlChatRepository
from app.infrastructure.chat.republish_guard import RedisRepublishGuard
from app.infrastructure.events.subscription_repository import (
    SqlEventSubscriptionRepository,
)
from app.infrastructure.images.image_store import LocalImageStore
from app.infrastructure.outings.participant_repository import (
    SqlOutingParticipantRepository,
)


@lru_cache
def get_chat_settings() -> ChatSettings:
    return ChatSettings()


ChatSettingsDep = Annotated[ChatSettings, Depends(get_chat_settings)]


def get_chat_image_uploads(
    conn: HTTPConnection, settings: ChatSettingsDep
) -> RedisChatImageUploads:
    return RedisChatImageUploads(
        conn.app.state.redis, settings.chat_image_upload_ttl_seconds
    )


def get_chat_service(conn: HTTPConnection, settings: ChatSettingsDep) -> ChatService:
    # Light objects over the lifespan resources (session factory, Redis).
    state = conn.app.state
    return ChatService(
        SqlChatRepository(state.session_factory),
        SqlEventSubscriptionRepository(state.session_factory),
        RedisSendRateLimiter(
            state.redis,
            settings.chat_rate_limit_messages,
            settings.chat_rate_limit_window_seconds,
        ),
        RedisPubSub(state.redis),
        RedisRepublishGuard(state.redis),
        outing_participants=SqlOutingParticipantRepository(state.session_factory),
        message_max_length=settings.chat_message_max_length,
        tracker=get_achievement_service(conn),
        image_uploads=get_chat_image_uploads(conn, settings),
    )


ChatServiceDep = Annotated[ChatService, Depends(get_chat_service)]


def get_chat_image_service(
    conn: HTTPConnection, settings: ChatSettingsDep
) -> ChatImageService:
    return ChatImageService(
        LocalImageStore(settings.media_root, folder=CHAT_IMAGE_FOLDER),
        RedisSendRateLimiter(
            conn.app.state.redis,
            settings.chat_image_rate_limit,
            settings.chat_image_rate_limit_window_seconds,
            key_prefix="chat-image",
        ),
        get_chat_image_uploads(conn, settings),
    )


ChatImageServiceDep = Annotated[ChatImageService, Depends(get_chat_image_service)]
