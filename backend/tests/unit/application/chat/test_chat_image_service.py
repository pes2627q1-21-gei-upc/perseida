"""TG-949: upload of a chat photo (ADR-0053)."""

import uuid

import pytest

from app.application.chat.chat_image_service import ChatImageService
from app.application.shared.errors import (
    ExternalServiceError,
    PayloadTooLargeError,
    RateLimitedError,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE, INVALID_IMAGE
from tests.fakes.chat_image_uploads import FakeChatImageUploads
from tests.fakes.stories import FakeStoryImageStore, FakeStoryRateLimiter

USER = uuid.uuid7()
PHOTO = b"\xff\xd8 a photo of the moon"


def _service(
    store: FakeStoryImageStore | None = None,
    limiter: FakeStoryRateLimiter | None = None,
    uploads: FakeChatImageUploads | None = None,
) -> ChatImageService:
    return ChatImageService(
        store or FakeStoryImageStore(),
        limiter or FakeStoryRateLimiter(),
        uploads or FakeChatImageUploads(),
    )


async def test_upload_stores_the_photo_and_returns_its_path() -> None:
    store = FakeStoryImageStore()

    path = await _service(store).upload(USER, PHOTO)

    assert store.saved == [path]


async def test_a_photo_over_the_limit_is_too_large_and_not_stored() -> None:
    store = FakeStoryImageStore()

    with pytest.raises(PayloadTooLargeError) as exc:
        await _service(store).upload(USER, b"x" * (IMAGE_MAX_BYTES + 1))

    assert exc.value.code == IMAGE_TOO_LARGE
    assert store.saved == []


async def test_a_photo_of_exactly_the_limit_is_accepted() -> None:
    await _service().upload(USER, b"x" * IMAGE_MAX_BYTES)


async def test_an_invalid_image_is_refused() -> None:
    with pytest.raises(ValidationError) as exc:
        await _service(FakeStoryImageStore(invalid=True)).upload(USER, PHOTO)

    assert exc.value.code == INVALID_IMAGE


async def test_too_many_uploads_are_rate_limited_before_storing() -> None:
    store = FakeStoryImageStore()
    limiter = FakeStoryRateLimiter(allowed=False)

    with pytest.raises(RateLimitedError):
        await _service(store, limiter).upload(USER, PHOTO)

    assert limiter.hits == [USER]
    assert store.saved == []


async def test_a_limiter_that_is_down_does_not_block_the_upload() -> None:
    store = FakeStoryImageStore()

    await _service(store, FakeStoryRateLimiter(fails=True)).upload(USER, PHOTO)

    assert len(store.saved) == 1


async def test_the_store_failing_propagates() -> None:
    class Broken(FakeStoryImageStore):
        async def save(self, data: bytes) -> str:
            raise ExternalServiceError("MEDIA_UNAVAILABLE")

    with pytest.raises(ExternalServiceError):
        await _service(Broken()).upload(USER, PHOTO)


async def test_the_upload_is_registered_to_its_author() -> None:
    uploads = FakeChatImageUploads()

    path = await _service(uploads=uploads).upload(USER, PHOTO)

    assert uploads.owners == {path: USER}


async def test_a_refused_photo_is_not_registered() -> None:
    uploads = FakeChatImageUploads()

    with pytest.raises(ValidationError):
        await _service(FakeStoryImageStore(invalid=True), uploads=uploads).upload(
            USER, PHOTO
        )

    assert uploads.owners == {}


async def test_the_uploads_registry_being_down_fails_the_upload() -> None:
    # A photo nobody could send is worse than a retry: the app uploads again.
    uploads = FakeChatImageUploads()
    uploads.down = True

    with pytest.raises(ExternalServiceError):
        await _service(uploads=uploads).upload(USER, PHOTO)
