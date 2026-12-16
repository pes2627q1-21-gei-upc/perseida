from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.posts.photo_vote_service import PhotoVoteService
from app.application.posts.post_interaction_service import PostInteractionService
from app.application.posts.post_service import PostService
from app.domain.posts.ports import PhotoVoteNotifier
from app.infrastructure.chat.rate_limiter import RedisSendRateLimiter
from app.infrastructure.direct_chat.repository import SqlUserBlockRepository
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.images.image_store import LocalImageStore
from app.infrastructure.notifications.repository import (
    SqlNotificationPreferenceRepository,
)
from app.infrastructure.posts.config import PostsSettings
from app.infrastructure.posts.photo_vote_repository import SqlPhotoVoteRepository
from app.infrastructure.posts.push_notifier import FcmPhotoVoteNotifier
from app.infrastructure.posts.repository import (
    SqlPostCommentRepository,
    SqlPostLikeRepository,
    SqlPostRepository,
)
from app.infrastructure.users.repository import SqlUserRepository


@lru_cache
def get_posts_settings() -> PostsSettings:
    return PostsSettings()


PostsSettingsDep = Annotated[PostsSettings, Depends(get_posts_settings)]


def get_post_service(conn: HTTPConnection, settings: PostsSettingsDep) -> PostService:
    # Light objects over the lifespan resources (session factory, Redis).
    state = conn.app.state
    return PostService(
        SqlPostRepository(state.session_factory),
        SqlEventRepository(state.session_factory),
        RedisSendRateLimiter(
            state.redis,
            settings.posts_write_rate_limit,
            settings.posts_write_rate_limit_window_seconds,
            key_prefix="posts",
        ),
        LocalImageStore(settings.media_root),
    )


PostServiceDep = Annotated[PostService, Depends(get_post_service)]


def get_post_interaction_service(
    conn: HTTPConnection, settings: PostsSettingsDep
) -> PostInteractionService:
    """Likes and comments on posts (TG-859), over the session factory and Redis."""
    state = conn.app.state
    factory = state.session_factory
    return PostInteractionService(
        SqlPostRepository(factory),
        SqlPostLikeRepository(factory),
        SqlPostCommentRepository(factory),
        RedisSendRateLimiter(
            state.redis,
            settings.posts_write_rate_limit,
            settings.posts_write_rate_limit_window_seconds,
            key_prefix="post_interactions",
        ),
    )


PostInteractionServiceDep = Annotated[
    PostInteractionService, Depends(get_post_interaction_service)
]


def get_photo_vote_service(conn: HTTPConnection) -> PhotoVoteService:
    """The vote for the best photo of an event (TG-67), over the session factory."""
    factory = conn.app.state.session_factory
    return PhotoVoteService(
        SqlPostRepository(factory),
        SqlEventRepository(factory),
        SqlPhotoVoteRepository(factory),
    )


PhotoVoteServiceDep = Annotated[PhotoVoteService, Depends(get_photo_vote_service)]


def get_photo_vote_notifier(conn: HTTPConnection) -> PhotoVoteNotifier | None:
    # Without a push service (an app built without its lifespan) nobody is told.
    push_service = getattr(conn.app.state, "push_service", None)
    if push_service is None:
        return None
    factory = conn.app.state.session_factory
    return FcmPhotoVoteNotifier(
        push_service,
        SqlUserRepository(factory),
        SqlNotificationPreferenceRepository(factory),
        SqlUserBlockRepository(factory),
    )


PhotoVoteNotifierDep = Annotated[
    PhotoVoteNotifier | None, Depends(get_photo_vote_notifier)
]
