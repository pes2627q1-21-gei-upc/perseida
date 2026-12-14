from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.outings.calendar_service import OutingCalendarService
from app.application.outings.outing_service import OutingService
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.outings.calendar import IcalOutingCalendarRenderer
from app.infrastructure.outings.participant_repository import (
    SqlOutingParticipantRepository,
)
from app.infrastructure.outings.repository import SqlOutingRepository


def get_outing_service(conn: HTTPConnection) -> OutingService:
    # Light objects over the engine created in the lifespan.
    factory = conn.app.state.session_factory
    return OutingService(
        SqlOutingRepository(factory),
        SqlEventRepository(factory),
        participants=SqlOutingParticipantRepository(factory),
        pubsub=RedisPubSub(conn.app.state.redis),
    )


OutingServiceDep = Annotated[OutingService, Depends(get_outing_service)]


def get_outing_calendar_service(conn: HTTPConnection) -> OutingCalendarService:
    return OutingCalendarService(
        SqlOutingRepository(conn.app.state.session_factory),
        IcalOutingCalendarRenderer(),
    )


OutingCalendarServiceDep = Annotated[
    OutingCalendarService, Depends(get_outing_calendar_service)
]
