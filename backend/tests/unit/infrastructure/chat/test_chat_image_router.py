"""POST /api/chat/images: upload of a chat photo (TG-949, ADR-0053)."""

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.chat.chat_image_service import ChatImageService
from app.application.shared.error_codes import RATE_LIMITED
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE, INVALID_IMAGE
from app.domain.users.models import User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.chat.dependencies import get_chat_image_service
from app.infrastructure.chat.router import router
from app.infrastructure.users.dependencies import get_user_service
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.chat_image_uploads import FakeChatImageUploads
from tests.fakes.stories import FakeStoryImageStore, FakeStoryRateLimiter
from tests.fakes.users import InMemoryUserRepository

IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
ME = User.create(google_sub="google-123", email="ana@example.com", display_name="Ana")
PHOTO = b"jpeg bytes"
URL = "/api/chat/images"


async def _client(
    store: FakeStoryImageStore, limiter: FakeStoryRateLimiter
) -> AsyncIterator[tuple[AsyncClient, dict[str, str]]]:
    auth = AuthService(
        FakeGoogleTokenVerifier(IDENTITY),
        FakeTokenCodec(),
        InMemorySessionStore(),
        FakeAccountGateway(),
        SessionDurations(access_seconds=900, refresh_seconds=2_592_000),
    )
    app = FastAPI()
    app.include_router(router, prefix="/api")
    register_error_handlers(app)
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(ME)
    )
    app.dependency_overrides[get_chat_image_service] = lambda: ChatImageService(
        store, limiter, FakeChatImageUploads()
    )
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


def _file(data: bytes = PHOTO) -> dict[str, tuple[str, bytes, str]]:
    return {"image": ("lluna.jpg", data, "image/jpeg")}


async def test_upload_returns_201_with_the_reference_and_the_url() -> None:
    store = FakeStoryImageStore()
    async for client, auth in _client(store, FakeStoryRateLimiter()):
        response = await client.post(URL, files=_file(), headers=auth)

    assert response.status_code == 201, response.text
    [path] = store.saved
    assert response.json() == {"image": path, "image_url": f"/media/{path}"}
    assert store.files[path] == PHOTO


async def test_upload_needs_a_session() -> None:
    store = FakeStoryImageStore()
    async for client, _ in _client(store, FakeStoryRateLimiter()):
        response = await client.post(URL, files=_file())

    assert response.status_code == 401
    assert response.json()["code"] == INVALID_SESSION
    assert store.saved == []


async def test_a_photo_over_5_mb_is_413() -> None:
    store = FakeStoryImageStore()
    async for client, auth in _client(store, FakeStoryRateLimiter()):
        response = await client.post(
            URL, files=_file(b"x" * (IMAGE_MAX_BYTES + 1)), headers=auth
        )

    assert response.status_code == 413
    assert response.json()["code"] == IMAGE_TOO_LARGE
    assert store.saved == []


async def test_a_file_that_is_not_an_image_is_422() -> None:
    async for client, auth in _client(
        FakeStoryImageStore(invalid=True), FakeStoryRateLimiter()
    ):
        response = await client.post(URL, files=_file(), headers=auth)

    assert response.status_code == 422
    assert response.json()["code"] == INVALID_IMAGE


@pytest.mark.parametrize(
    "files",
    [
        {},
        {"other": ("a.jpg", PHOTO, "image/jpeg")},
    ],
    ids=["missing", "misnamed"],
)
async def test_a_form_without_only_the_image_part_is_refused(
    files: dict[str, tuple[str, bytes, str]],
) -> None:
    async for client, auth in _client(FakeStoryImageStore(), FakeStoryRateLimiter()):
        response = await client.post(
            URL, files=files or None, data={"x": "1"}, headers=auth
        )

    assert response.status_code in (400, 422)


async def test_too_many_uploads_are_429() -> None:
    async for client, auth in _client(
        FakeStoryImageStore(), FakeStoryRateLimiter(allowed=False)
    ):
        response = await client.post(URL, files=_file(), headers=auth)

    assert response.status_code == 429
    assert response.json()["code"] == RATE_LIMITED
