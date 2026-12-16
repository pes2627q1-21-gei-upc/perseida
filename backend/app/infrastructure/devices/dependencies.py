from typing import Annotated

from fastapi import Depends
from starlette.requests import HTTPConnection

from app.application.devices.device_service import DeviceService, PushService


def get_device_service(conn: HTTPConnection) -> DeviceService:
    # Built in the lifespan: it shares the session factory and the push sender.
    service: DeviceService = conn.app.state.device_service
    return service


def get_push_service(conn: HTTPConnection) -> PushService:
    service: PushService = conn.app.state.push_service
    return service


DeviceServiceDep = Annotated[DeviceService, Depends(get_device_service)]
PushServiceDep = Annotated[PushService, Depends(get_push_service)]
