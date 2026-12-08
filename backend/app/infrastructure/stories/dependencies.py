from datetime import UTC, datetime
from functools import lru_cache

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.application.stories.story_service import StoryService
from app.infrastructure.chat.rate_limiter import RedisSendRateLimiter
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.images.image_store import LocalImageStore
from app.infrastructure.stories.config import StoriesSettings
from app.infrastructure.stories.repository import SqlStoryRepository


@lru_cache
def get_stories_settings() -> StoriesSettings:
    return StoriesSettings()


def _utc_now() -> datetime:
    return datetime.now(UTC)


def build_story_service(
    session_factory: async_sessionmaker[AsyncSession],
    redis: Redis,
    settings: StoriesSettings,
) -> StoryService:
    """The story use cases over the lifespan resources (session factory, Redis).

    Shared by the scheduler purge and, later, the HTTP provider (ADR-0017).
    """
    return StoryService(
        SqlStoryRepository(session_factory),
        SqlEventRepository(session_factory),
        RedisSendRateLimiter(
            redis,
            settings.stories_create_rate_limit,
            settings.stories_create_rate_limit_window_seconds,
            key_prefix="stories",
        ),
        LocalImageStore(settings.media_root, folder="stories"),
        now=_utc_now,
    )
