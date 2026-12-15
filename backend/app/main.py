import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

import httpx
from fastapi import FastAPI
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.application.chat.chat_service import ApprovedMessagePublisher
from app.application.devices.device_service import DeviceService, PushService
from app.application.moderation.review_service import ModerationReviewService
from app.application.notifications.daily_image_notification_service import (
    DailyImageNotificationService,
)
from app.application.notifications.event_notification_service import (
    EventNotificationService,
)
from app.domain.moderation.models import ContentKind
from app.domain.moderation.ports import ApprovedContentListener, ModeratedContent
from app.infrastructure.achievements.router import router as achievements_router
from app.infrastructure.api.correlation import CorrelationIdMiddleware
from app.infrastructure.api.cors import add_cors
from app.infrastructure.api.error_handlers import (
    UnexpectedErrorMiddleware,
    register_error_handlers,
)
from app.infrastructure.api.openapi import install_openapi_cleanup
from app.infrastructure.api.security_headers import SecurityHeadersMiddleware
from app.infrastructure.apod.config import NasaSettings, TranslatorSettings
from app.infrastructure.apod.dependencies import (
    build_apod_provider,
    build_apod_translator,
)
from app.infrastructure.apod.router import router as apod_router
from app.infrastructure.asteroids.config import JplSettings
from app.infrastructure.asteroids.dependencies import build_jpl_client, jpl_timeout
from app.infrastructure.asteroids.router import router as asteroids_router
from app.infrastructure.auth.config import AuthSettings
from app.infrastructure.auth.dependencies import build_auth_service
from app.infrastructure.auth.router import router as auth_router
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.cache.redis_cache import RedisCache
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions
from app.infrastructure.chat.approval_listener import ChatApprovalListener
from app.infrastructure.chat.moderated_content import (
    chat_moderated_content,
    chat_reviewable_content,
)
from app.infrastructure.chat.repository import SqlChatRepository
from app.infrastructure.chat.router import router as chat_router
from app.infrastructure.devices.repository import SqlDeviceRegistry
from app.infrastructure.devices.router import admin_router as devices_admin_router
from app.infrastructure.devices.router import router as devices_router
from app.infrastructure.direct_chat.broadcaster import DirectMessagePubSubBroadcaster
from app.infrastructure.direct_chat.fcm_push_notifier import build_push_notifier
from app.infrastructure.direct_chat.moderated_content import (
    direct_moderated_content,
    direct_reviewable_content,
)
from app.infrastructure.direct_chat.outbox import DirectOutboxDispatcher
from app.infrastructure.direct_chat.router import router as direct_chat_router
from app.infrastructure.e2e.config import E2ESettings
from app.infrastructure.e2e.dependencies import build_test_login_service
from app.infrastructure.e2e.router import router as e2e_auth_router
from app.infrastructure.e2e.transport import e2e_transport
from app.infrastructure.events.admin_router import router as events_admin_router
from app.infrastructure.events.config import EventsSettings
from app.infrastructure.events.dependencies import build_event_service
from app.infrastructure.events.explanations import JsonExplanationCatalog
from app.infrastructure.events.launch_library import LaunchLibraryEventSource
from app.infrastructure.events.meteor_catalog import MeteorShowerCatalogSource
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.events.router import router as events_router
from app.infrastructure.events.skyfield_lunar import SkyfieldLunarCalculator
from app.infrastructure.events.skyfield_source import SkyfieldLunarSource
from app.infrastructure.events.subscriptions_router import (
    router as subscriptions_router,
)
from app.infrastructure.events.usno import UsnoSolarEclipseSource
from app.infrastructure.events.usno_local import UsnoSolarEclipseLocal
from app.infrastructure.events.usno_rate_limit import UsnoRateLimiter
from app.infrastructure.follows.router import router as follows_router
from app.infrastructure.health.dependencies import build_health_service
from app.infrastructure.health.router import router as health_router
from app.infrastructure.logging import configure_logging
from app.infrastructure.meeting_points.config import SpotwiseSettings
from app.infrastructure.meeting_points.dependencies import build_space_search
from app.infrastructure.meeting_points.router import router as meeting_points_router
from app.infrastructure.minigame.bank import JsonMinigameQuestionBank
from app.infrastructure.minigame.router import router as minigame_router
from app.infrastructure.moderation.client import build_moderation_http
from app.infrastructure.moderation.config import ModerationSettings
from app.infrastructure.moderation.content_by_kind import ModeratedContentByKind
from app.infrastructure.moderation.dependencies import build_moderation_worker
from app.infrastructure.moderation.review_repository import SqlModerationReviews
from app.infrastructure.moderation.router import (
    admin_router as moderation_reviews_admin_router,
)
from app.infrastructure.moderation.status_notifier import (
    PubSubModerationStatusNotifier,
)
from app.infrastructure.notifications.daily_image import (
    ApodDailyImageSource,
    SqlDailyImageAudience,
    SqlDailyImageLog,
)
from app.infrastructure.notifications.delivery_log import SqlReminderDeliveryLog
from app.infrastructure.notifications.reminder_audience import SqlReminderAudience
from app.infrastructure.notifications.router import router as notifications_router
from app.infrastructure.observation_zones.config import OpenMeteoSettings
from app.infrastructure.observation_zones.dependencies import (
    build_cloud_forecast_source,
    open_meteo_timeout,
)
from app.infrastructure.observation_zones.router import (
    router as observation_zones_router,
)
from app.infrastructure.outings.router import router as outings_router
from app.infrastructure.persistence import models  # noqa: F401  (naming convention)
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.config import PostsSettings
from app.infrastructure.posts.moderated_content import (
    ReviewablePosts,
    SqlModeratedPosts,
)
from app.infrastructure.posts.photo_votes_router import router as photo_votes_router
from app.infrastructure.posts.router import router as posts_router
from app.infrastructure.push.config import PushSettings
from app.infrastructure.push.dependencies import build_push_sender, close_push_sender
from app.infrastructure.push.disabled_sender import DisabledPushSender
from app.infrastructure.quiz.router import router as quiz_router
from app.infrastructure.realtime.config import RealtimeSettings
from app.infrastructure.realtime.router import router as realtime_router
from app.infrastructure.reports.router import admin_router as reports_admin_router
from app.infrastructure.reports.router import router as reports_router
from app.infrastructure.scheduler.dependencies import (
    get_job_scheduler,
    get_scheduler_settings,
)
from app.infrastructure.scheduler.jobs import register_jobs
from app.infrastructure.stories.dependencies import (
    build_story_service,
    get_stories_settings,
)
from app.infrastructure.stories.moderated_content import SqlModeratedStories
from app.infrastructure.stories.router import router as stories_router
from app.infrastructure.streaks.router import router as streaks_router
from app.infrastructure.supervision.router import router as supervision_router
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.admin_router import admin_router as users_admin_router
from app.infrastructure.users.dependencies import (
    build_user_admin_service,
    build_user_service,
)
from app.infrastructure.users.router import router as users_router

GOOGLE_HTTP_TIMEOUT_SECONDS = 5.0


def build_moderated_content(
    session_factory: async_sessionmaker[AsyncSession],
) -> ModeratedContent:
    """The content the moderation worker evaluates, one adapter per kind. Composed
    here, the only place that knows the content modules (ADR-0016)."""
    return ModeratedContentByKind(
        {
            ContentKind.POST: SqlModeratedPosts(session_factory),
            ContentKind.STORY: SqlModeratedStories(session_factory),
            ContentKind.CHAT_MESSAGE: chat_moderated_content(session_factory),
            ContentKind.DIRECT_MESSAGE: direct_moderated_content(session_factory),
        }
    )


def build_moderation_reviews(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlModerationReviews:
    """The queue of reviews of the moderators (TG-812), composed here for the same
    reason as the content (ADR-0016)."""
    return SqlModerationReviews(
        session_factory,
        {
            ContentKind.POST: ReviewablePosts(),
            ContentKind.CHAT_MESSAGE: chat_reviewable_content(),
            ContentKind.DIRECT_MESSAGE: direct_reviewable_content(),
        },
    )


def build_approval_listener(
    session_factory: async_sessionmaker[AsyncSession], redis: Redis
) -> ApprovedContentListener:
    """What happens once the worker approves content: the chat messages go out
    (TG-81). Composed here for the same reason as the content (ADR-0016)."""
    return ChatApprovalListener(
        ApprovedMessagePublisher(SqlChatRepository(session_factory), RedisPubSub(redis))
    )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    moderation_settings = ModerationSettings()
    posts_settings = PostsSettings()
    redis_settings = RedisSettings()
    auth_settings = AuthSettings()
    settings = DatabaseSettings()
    nasa_settings = NasaSettings()
    translator_settings = TranslatorSettings()
    events_settings = EventsSettings()
    spotwise_settings = SpotwiseSettings()
    open_meteo_settings = OpenMeteoSettings()
    jpl_settings = JplSettings()
    scheduler_settings = get_scheduler_settings()
    e2e_mode = E2ESettings().e2e_login_enabled
    scheduler = (
        get_job_scheduler()
        if scheduler_settings.scheduler_enabled and not e2e_mode
        else None
    )
    timeout = redis_settings.redis_socket_timeout_seconds
    redis = Redis.from_url(
        redis_settings.redis_url,
        decode_responses=True,
        socket_connect_timeout=timeout,
        socket_timeout=timeout,
        max_connections=redis_settings.redis_max_connections,
    )
    # Every subscription of the process on one pub/sub connection (issue #663).
    subscriptions = RedisSubscriptions(
        redis,
        queue_size=redis_settings.redis_pubsub_queue_size,
        timeout_seconds=timeout,
    )
    try:
        app.state.redis = redis
        app.state.redis_subscriptions = subscriptions
        app.state.cache_default_ttl_seconds = redis_settings.cache_default_ttl_seconds
        app.state.realtime_config = RealtimeSettings().config()
        async with httpx.AsyncClient(
            timeout=GOOGLE_HTTP_TIMEOUT_SECONDS, transport=e2e_transport(e2e_mode)
        ) as client:
            engine = create_async_engine(settings.database_url, hide_parameters=True)
            try:
                session_factory = async_sessionmaker(
                    engine,
                    expire_on_commit=False,
                )
                app.state.session_factory = session_factory
                # Single-flight of the supervision metrics (TG-79, ADR-0017).
                app.state.supervision_metrics_lock = asyncio.Lock()
                # The minigame bank, read once per process (TG-97, ADR-0017).
                app.state.minigame_bank = JsonMinigameQuestionBank.load()
                app.state.health_service = build_health_service(
                    session_factory, redis, scheduler
                )
                user_service = build_user_service(session_factory)
                app.state.user_service = user_service
                app.state.user_admin_service = build_user_admin_service(
                    session_factory, redis
                )
                app.state.auth_service = build_auth_service(
                    auth_settings, redis, client, UserAccountGateway(user_service)
                )
                if e2e_mode:
                    app.state.test_login_service = build_test_login_service(
                        app.state.auth_service, session_factory
                    )
                device_registry = SqlDeviceRegistry(session_factory)
                device_service = DeviceService(device_registry)
                # One sender per process: the Firebase app is created once.
                push_service = PushService(
                    device_registry,
                    DisabledPushSender()
                    if e2e_mode
                    else build_push_sender(PushSettings()),
                )
                app.state.device_service = device_service
                app.state.push_service = push_service
                nasa_timeout = nasa_settings.nasa_timeout_seconds
                async with (
                    httpx.AsyncClient(
                        transport=e2e_transport(e2e_mode),
                        timeout=httpx.Timeout(
                            nasa_timeout,
                            connect=nasa_settings.nasa_connect_timeout_seconds,
                        ),
                    ) as nasa_http,
                    httpx.AsyncClient(
                        transport=e2e_transport(e2e_mode),
                        timeout=httpx.Timeout(
                            events_settings.events_timeout_seconds,
                            connect=events_settings.events_connect_timeout_seconds,
                        ),
                    ) as events_http,
                    httpx.AsyncClient(
                        transport=e2e_transport(e2e_mode),
                        timeout=spotwise_settings.spotwise_timeout_seconds,
                    ) as spotwise_http,
                    httpx.AsyncClient(
                        transport=e2e_transport(e2e_mode),
                        timeout=open_meteo_timeout(open_meteo_settings),
                    ) as open_meteo_http,
                    httpx.AsyncClient(
                        timeout=jpl_timeout(jpl_settings),
                        transport=e2e_transport(e2e_mode),
                    ) as jpl_http,
                    build_moderation_http(e2e_transport(e2e_mode)) as moderation_http,
                    # LibreTranslate is an internal service too: same client (TG-869).
                    build_moderation_http(e2e_transport(e2e_mode)) as translator_http,
                ):
                    # Spotwise without a token: its example answer (TG-352).
                    app.state.space_search = build_space_search(
                        spotwise_settings, spotwise_http
                    )
                    # Open-Meteo: cloud cover of the observation zones (TG-69).
                    app.state.cloud_forecast_source = build_cloud_forecast_source(
                        open_meteo_settings, open_meteo_http
                    )
                    app.state.sky_conditions_lock = asyncio.Lock()
                    # JPL: close approaches and impact risk of asteroids (TG-54).
                    app.state.jpl = build_jpl_client(jpl_settings, jpl_http)
                    app.state.asteroids_approaches_lock = asyncio.Lock()
                    app.state.asteroids_risks_lock = asyncio.Lock()
                    # One quota shared by all USNO calls in this process.
                    usno_rate_limiter = UsnoRateLimiter()
                    # One instance per process: LL2 enforces its quota and
                    # Skyfield loads the ephemeris once (ADR-0031).
                    app.state.event_sources = [
                        LaunchLibraryEventSource(
                            events_http, events_settings.launch_library_url
                        ),
                        UsnoSolarEclipseSource(
                            events_http, rate_limiter=usno_rate_limiter
                        ),
                        SkyfieldLunarSource(),
                        MeteorShowerCatalogSource(),
                    ]
                    if e2e_mode:
                        app.state.event_sources = []
                    # The same classes as the HTTP providers (ADR-0017). The admin
                    # endpoint needs it even when the scheduler is disabled.
                    event_repository = SqlEventRepository(session_factory)
                    event_notifications = EventNotificationService(
                        events=build_event_service(
                            session_factory,
                            app.state.event_sources,
                            RedisCache(redis, redis_settings.cache_default_ttl_seconds),
                        ),
                        audience=SqlReminderAudience(session_factory),
                        log=SqlReminderDeliveryLog(session_factory),
                        push=push_service,
                        event_repository=event_repository,
                    )
                    app.state.event_notification_service = event_notifications
                    # The sheet of an event (TG-55): one USNO adapter per process,
                    # as its locks give a single call per place and day.
                    app.state.lunar_calculator = SkyfieldLunarCalculator()
                    app.state.solar_eclipse_local = UsnoSolarEclipseLocal(
                        events_http,
                        RedisCache(redis, redis_settings.cache_default_ttl_seconds),
                        rate_limiter=usno_rate_limiter,
                    )
                    app.state.explanations = JsonExplanationCatalog()
                    app.state.nasa_http = nasa_http
                    app.state.nasa_api_key = nasa_settings.nasa_api_key
                    app.state.nasa_timeout_seconds = nasa_timeout
                    app.state.nasa_apod_feed_url = nasa_settings.nasa_apod_feed_url
                    app.state.nasa_apod_api_url = nasa_settings.nasa_apod_api_url
                    app.state.apod_translator = build_apod_translator(
                        translator_settings, translator_http
                    )
                    dispatcher = DirectOutboxDispatcher(
                        session_factory,
                        DirectMessagePubSubBroadcaster(
                            RedisPubSub(redis), timeout_seconds=timeout
                        ),
                        build_push_notifier(push_service, session_factory),
                    )
                    outbox_task = asyncio.create_task(dispatcher.run())
                    moderated_content = build_moderated_content(session_factory)
                    # Shared by the worker and the human review (TG-812).
                    approval_listener = build_approval_listener(session_factory, redis)
                    status_notifier = PubSubModerationStatusNotifier(
                        moderated_content, RedisPubSub(redis)
                    )
                    app.state.moderation_review_service = ModerationReviewService(
                        build_moderation_reviews(session_factory),
                        approval_listener,
                        status_notifier,
                    )
                    moderation_worker = build_moderation_worker(
                        moderation_settings,
                        session_factory,
                        moderation_http,
                        posts_settings.media_root,
                        content=moderated_content,
                        listener=approval_listener,
                        notifier=status_notifier,
                    )
                    moderation_task = asyncio.create_task(moderation_worker.run())
                    try:
                        if scheduler:
                            daily_image = DailyImageNotificationService(
                                ApodDailyImageSource(
                                    build_apod_provider(
                                        app.state,
                                        RedisCache(
                                            redis,
                                            redis_settings.cache_default_ttl_seconds,
                                        ),
                                    )
                                ),
                                SqlDailyImageAudience(session_factory),
                                SqlDailyImageLog(session_factory),
                                push_service,
                            )
                            register_jobs(
                                scheduler,
                                event_notifications,
                                # The purge of the expired stories (TG-68).
                                build_story_service(
                                    session_factory, redis, get_stories_settings()
                                ),
                                daily_image=daily_image,
                                interval_seconds=(
                                    scheduler_settings.event_notifications_interval_seconds
                                ),
                                stories_purge_interval_seconds=(
                                    scheduler_settings.stories_purge_interval_seconds
                                ),
                            )
                            scheduler.start()
                        yield
                    finally:
                        moderation_task.cancel()
                        with suppress(asyncio.CancelledError):
                            await moderation_task
                        outbox_task.cancel()
                        with suppress(asyncio.CancelledError):
                            await outbox_task
                        try:
                            if scheduler:
                                await scheduler.shutdown()
                        finally:
                            # Outbox and scheduler (the sender's users) are stopped.
                            close_push_sender()
            finally:
                await engine.dispose()
    finally:
        await subscriptions.aclose()
        await redis.aclose()


def create_app() -> FastAPI:
    configure_logging()
    app = FastAPI(
        title="Perseida API",
        description="Backend oficial del projecte Perseida - "
        "Arquitectura Hexagonal i API",
        version="0.3.0",
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    register_error_handlers(app)
    # Reverse wrap (Security > Correlation > CORS > errors): preflights get both
    # headers and an unexpected 500 crosses all three (TG-599).
    app.add_middleware(UnexpectedErrorMiddleware)
    add_cors(app)
    app.add_middleware(CorrelationIdMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    app.include_router(health_router, prefix="/api")
    app.include_router(apod_router, prefix="/api")
    app.include_router(auth_router, prefix="/api")
    if E2ESettings().e2e_login_enabled:
        app.include_router(e2e_auth_router, prefix="/api")
    app.include_router(follows_router, prefix="/api")
    app.include_router(users_router, prefix="/api")
    app.include_router(users_admin_router, prefix="/api")
    app.include_router(notifications_router, prefix="/api")
    app.include_router(devices_router, prefix="/api")
    app.include_router(devices_admin_router, prefix="/api")
    app.include_router(realtime_router, prefix="/api")
    app.include_router(events_router, prefix="/api")
    app.include_router(events_admin_router, prefix="/api")
    app.include_router(subscriptions_router, prefix="/api")
    app.include_router(quiz_router, prefix="/api")
    app.include_router(streaks_router, prefix="/api")
    app.include_router(achievements_router, prefix="/api")
    app.include_router(outings_router, prefix="/api")
    app.include_router(posts_router, prefix="/api")
    app.include_router(stories_router, prefix="/api")
    app.include_router(photo_votes_router, prefix="/api")
    app.include_router(reports_router, prefix="/api")
    app.include_router(reports_admin_router, prefix="/api")
    app.include_router(moderation_reviews_admin_router, prefix="/api")
    app.include_router(chat_router, prefix="/api")
    app.include_router(direct_chat_router, prefix="/api")
    app.include_router(meeting_points_router, prefix="/api")
    app.include_router(supervision_router, prefix="/api")
    app.include_router(minigame_router, prefix="/api")
    app.include_router(observation_zones_router, prefix="/api")
    app.include_router(asteroids_router, prefix="/api")
    install_openapi_cleanup(app)
    return app


app = create_app()
