"""Images of the posts (TG-96) together with the offline writes (TG-66): a write
that is not applied must neither remove the image of a post that stays nor leave
a file that no post points to.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.posts.post_service import PostService
from app.domain.posts.models import PostAuthor
from app.domain.shared.errors import StaleWriteError
from tests.factories.events import make_event
from tests.fakes.events import FakeEventRepository
from tests.fakes.posts import FakeImageStore, FakePostRepository, FakeRateLimiter

EVENT = make_event(datetime(2026, 12, 4, 12, 0, tzinfo=UTC))
ANNA = PostAuthor(id=uuid.uuid7(), name="Anna")
PHOTO = b"jpeg bytes"


def _service() -> tuple[PostService, FakePostRepository, FakeImageStore]:
    repository, images = FakePostRepository(), FakeImageStore()
    service = PostService(
        repository, FakeEventRepository([EVENT]), FakeRateLimiter(), images
    )
    return service, repository, images


async def test_tg66_a_stale_delete_keeps_the_image_of_the_post() -> None:
    service, repository, images = _service()
    post = await service.create_post(EVENT.id, ANNA, "Saturn", PHOTO)

    with pytest.raises(StaleWriteError) as error:
        await service.delete_post(
            post.id, ANNA.id, client_updated_at=post.updated_at - timedelta(minutes=1)
        )

    assert error.value.current == post
    assert repository.posts[post.id] == post
    assert list(images.files) == [post.image_path]


async def test_tg66_a_resent_post_with_an_image_stores_one_file() -> None:
    service, repository, images = _service()
    client_id = uuid.uuid4()

    first = await service.create_post(
        EVENT.id, ANNA, "Saturn", PHOTO, client_id=client_id
    )
    second = await service.create_post(
        EVENT.id, ANNA, "Saturn", PHOTO, client_id=client_id
    )

    assert second == first
    assert list(repository.posts) == [first.id]
    assert list(images.files) == [first.image_path]
