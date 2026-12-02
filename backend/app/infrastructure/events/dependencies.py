from collections.abc import Sequence
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import HTTPConnection

from app.application.events.event_details_service import EventDetailsService
from app.application.events.event_service import EventService
from app.application.events.subscription_service import SubscriptionService
from app.domain.events.ports import EventSource
from app.domain.shared.ports import Cache
from app.infrastructure.cache.dependencies import CacheDep, PubSubDep
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.events.subscription_repository import (
    SqlEventSubscriptionRepository,
)


def build_event_service(
    session_factory: async_sessionmaker[AsyncSession],
    sources: Sequence[EventSource],
    cache: Cache,
) -> EventService:
    """Build the event service from the shared application resources."""
    return EventService(SqlEventRepository(session_factory), sources, cache)


def get_event_service(conn: HTTPConnection, cache: CacheDep) -> EventService:
    # Light objects over the lifespan resources (engine, sources, Redis).
    state = conn.app.state
    return build_event_service(
        state.session_factory,
        state.event_sources,
        cache,
    )


EventServiceDep = Annotated[EventService, Depends(get_event_service)]


def get_subscription_service(
    conn: HTTPConnection, pubsub: PubSubDep
) -> SubscriptionService:
    # Light objects over the engine's session factory, owned by the lifespan.
    session_factory = conn.app.state.session_factory
    return SubscriptionService(
        SqlEventRepository(session_factory),
        SqlEventSubscriptionRepository(session_factory),
        pubsub,
    )


SubscriptionServiceDep = Annotated[
    SubscriptionService, Depends(get_subscription_service)
]


def get_event_details_service(conn: HTTPConnection) -> EventDetailsService:
    # The calculator, the catalogs and USNO (with its locks) live in the
    # lifespan: one instance per process.
    state = conn.app.state
    return EventDetailsService(
        SqlEventRepository(state.session_factory),
        state.lunar_calculator,
        state.meteor_showers,
        state.solar_eclipse_local,
        state.explanations,
    )


EventDetailsServiceDep = Annotated[
    EventDetailsService, Depends(get_event_details_service)
]
