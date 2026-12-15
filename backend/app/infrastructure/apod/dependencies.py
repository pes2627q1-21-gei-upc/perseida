from typing import Annotated

import httpx
from fastapi import Depends
from starlette.datastructures import State
from starlette.requests import HTTPConnection

from app.application.apod.apod_activity_service import ApodActivityService
from app.application.apod.apod_service import ApodService
from app.domain.apod.ports import ApodProvider, ApodTranslator
from app.domain.shared.ports import Cache
from app.infrastructure.apod.activity_registrar import UserStreakActivityRegistrar
from app.infrastructure.apod.config import TranslatorSettings
from app.infrastructure.apod.libretranslate_client import LibreTranslateClient
from app.infrastructure.apod.nasa_client import NasaApodClient
from app.infrastructure.apod.nasa_feed_client import NasaApodFeedClient
from app.infrastructure.apod.nasa_provider import NasaApodProvider
from app.infrastructure.apod.repository import SqlApodRepository
from app.infrastructure.cache.dependencies import CacheDep, get_cache
from app.infrastructure.streaks.dependencies import StreakServiceDep
from app.infrastructure.users.dependencies import UserServiceDep


def get_apod_provider(conn: HTTPConnection, cache: CacheDep) -> ApodProvider:
    # Light objects over the lifespan resources (HTTP client, Redis, engine).
    return build_apod_provider(conn.app.state, cache)


def build_apod_provider(state: State, cache: Cache) -> ApodProvider:
    """The provider of the requests, also built by the lifespan for its job."""
    client = NasaApodClient(
        state.nasa_http,
        state.nasa_api_key,
        state.nasa_timeout_seconds,
        state.nasa_apod_api_url,
    )
    feed_client = NasaApodFeedClient(
        state.nasa_http, state.nasa_timeout_seconds, state.nasa_apod_feed_url
    )
    return NasaApodProvider(
        client=client,
        feed_client=feed_client,
        cache=cache,
        repository=SqlApodRepository(state.session_factory),
    )


def build_apod_translator(
    settings: TranslatorSettings, http: httpx.AsyncClient
) -> ApodTranslator | None:
    """LibreTranslate when it is configured; otherwise, none (TG-869)."""
    if settings.libretranslate_url is None:
        return None
    return LibreTranslateClient(
        http,
        settings.libretranslate_url,
        settings.libretranslate_timeout_seconds,
        settings.libretranslate_api_key,
    )


def get_apod_service(
    conn: HTTPConnection,
    provider: Annotated[ApodProvider, Depends(get_apod_provider)],
) -> ApodService:
    # Set by the lifespan; an app without it (unit tests) does not translate.
    translator: ApodTranslator | None = getattr(conn.app.state, "apod_translator", None)
    # Redis only when there is something to translate.
    cache = None if translator is None else get_cache(conn)
    return ApodService(provider=provider, translator=translator, cache=cache)


ApodServiceDep = Annotated[ApodService, Depends(get_apod_service)]


def get_apod_activity_service(
    users: UserServiceDep, streaks: StreakServiceDep
) -> ApodActivityService:
    return ApodActivityService(UserStreakActivityRegistrar(users, streaks))


ApodActivityServiceDep = Annotated[
    ApodActivityService, Depends(get_apod_activity_service)
]
