"""TG-949: the services that accept a photo are built with the registry of uploads.

Without it a service refuses every photo, so a provider that forgot it would break the
feature in production while every unit test of the service passed.
"""

from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import MagicMock

from starlette.requests import HTTPConnection

from app.infrastructure.chat.config import ChatSettings
from app.infrastructure.chat.dependencies import (
    get_chat_image_service,
    get_chat_service,
)
from app.infrastructure.chat.image_uploads import RedisChatImageUploads
from app.infrastructure.direct_chat.dependencies import get_direct_chat_service


def _conn() -> HTTPConnection:
    state = SimpleNamespace(
        redis=MagicMock(),
        session_factory=MagicMock(),
        push_service=MagicMock(),
        achievement_service=MagicMock(),
    )
    return cast(HTTPConnection, SimpleNamespace(app=SimpleNamespace(state=state)))


def _uploads(service: object) -> Any:
    return getattr(service, "_image_uploads", None)


def test_the_claim_lasts_a_few_hours_by_default() -> None:
    assert ChatSettings().chat_image_upload_ttl_seconds == 6 * 3600


def test_the_room_service_checks_who_uploaded_the_photo() -> None:
    service = get_chat_service(_conn(), ChatSettings())

    assert isinstance(_uploads(service), RedisChatImageUploads)


def test_the_direct_service_checks_who_uploaded_the_photo() -> None:
    service = get_direct_chat_service(_conn(), ChatSettings())

    assert isinstance(_uploads(service), RedisChatImageUploads)


def test_the_upload_service_registers_who_uploaded_the_photo() -> None:
    service = get_chat_image_service(_conn(), ChatSettings())

    assert isinstance(getattr(service, "_uploads", None), RedisChatImageUploads)
