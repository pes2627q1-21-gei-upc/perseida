"""PostService: last-write-wins on edit and delete and an idempotent create with
``client_id`` (TG-66, tasca 787). In-memory fakes; the fake repository applies
the conditional write the SQL one does."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.posts.post_service import PostService
from app.application.shared.errors import ForbiddenError, RateLimitedError
from app.domain.posts.models import Post, PostAuthor
from app.domain.shared.errors import NotFoundError, StaleWriteError
from tests.factories.events import make_event
from tests.fakes.events import FakeEventRepository
from tests.fakes.posts import FakeImageStore, FakePostRepository, FakeRateLimiter

EVENT = make_event(datetime(2026, 12, 4, 12, 0, tzinfo=UTC))
ANNA = PostAuthor(id=uuid.uuid7(), name="Anna")
BIEL = PostAuthor(id=uuid.uuid7(), name="Biel")


def _service(
    *posts: Post, limiter: FakeRateLimiter | None = None
) -> tuple[PostService, FakePostRepository]:
    repository = FakePostRepository(list(posts))
    service = PostService(
        repository,
        FakeEventRepository([EVENT]),
        limiter or FakeRateLimiter(),
        FakeImageStore(),
    )
    return service, repository


def _stored(author: PostAuthor = ANNA) -> Post:
    """A post written an hour ago (the service reads the real clock)."""
    return Post.create(
        event_id=EVENT.id,
        author=author,
        text="Text original",
        now=datetime.now(UTC) - timedelta(hours=1),
    )


# --- update ---------------------------------------------------------------------


async def test_tg66_an_edit_made_offline_keeps_the_client_time() -> None:
    post = _stored()
    service, repository = _service(post)
    client_time = post.updated_at + timedelta(minutes=10)

    updated = await service.update_post(
        post.id, ANNA.id, "Editat sense connexió", client_updated_at=client_time
    )

    assert updated.updated_at == client_time
    # TG-81: edited_at only moves when the new text is published.
    assert updated.edited_at == post.edited_at
    assert repository.posts[post.id].text == "Editat sense connexió"
    assert repository.posts[post.id].updated_at == client_time


async def test_tg66_an_edit_older_than_the_stored_post_is_stale() -> None:
    post = _stored()
    service, repository = _service(post)

    with pytest.raises(StaleWriteError) as error:
        await service.update_post(
            post.id,
            ANNA.id,
            "Edició antiga",
            client_updated_at=post.updated_at - timedelta(minutes=1),
        )

    assert error.value.code == "STALE_WRITE"
    assert error.value.current == post
    assert repository.posts[post.id] == post


async def test_tg66_an_edit_with_a_clock_ahead_is_stamped_with_the_server_time() -> (
    None
):
    post = _stored()
    service, _ = _service(post)
    before = datetime.now(UTC)

    updated = await service.update_post(
        post.id,
        ANNA.id,
        "Rellotge avançat",
        client_updated_at=before + timedelta(days=1),
    )

    assert before <= updated.updated_at <= datetime.now(UTC)


async def test_tg66_an_edit_without_client_time_is_applied_as_before() -> None:
    post = _stored()
    service, repository = _service(post)
    before = datetime.now(UTC)

    updated = await service.update_post(post.id, ANNA.id, "Edició en línia")

    assert before <= updated.updated_at <= datetime.now(UTC)
    assert repository.posts[post.id].text == "Edició en línia"


# --- delete ---------------------------------------------------------------------


async def test_tg66_a_delete_newer_than_the_stored_post_removes_it() -> None:
    post = _stored()
    service, repository = _service(post)

    await service.delete_post(
        post.id, ANNA.id, client_updated_at=post.updated_at + timedelta(minutes=1)
    )

    assert post.id not in repository.posts


async def test_tg66_a_delete_older_than_the_stored_post_is_stale() -> None:
    post = _stored()
    service, repository = _service(post)

    with pytest.raises(StaleWriteError) as error:
        await service.delete_post(
            post.id, ANNA.id, client_updated_at=post.updated_at - timedelta(minutes=1)
        )

    assert error.value.current == post
    assert repository.posts[post.id] == post


async def test_tg66_a_delete_without_client_time_is_applied_as_before() -> None:
    post = _stored()
    service, repository = _service(post)

    await service.delete_post(post.id, ANNA.id)

    assert post.id not in repository.posts


# --- order of the checks: 404, 403 and 429 before last-write-wins -------------

OLD = datetime(2000, 1, 1, tzinfo=UTC)


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg66_an_unknown_post_is_404_even_with_an_old_client_time(
    operation: str,
) -> None:
    service, _ = _service()

    with pytest.raises(NotFoundError):
        if operation == "update":
            await service.update_post(uuid.uuid7(), ANNA.id, "x", client_updated_at=OLD)
        else:
            await service.delete_post(uuid.uuid7(), ANNA.id, client_updated_at=OLD)


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg66_a_post_of_another_author_is_403_even_with_an_old_client_time(
    operation: str,
) -> None:
    post = _stored(BIEL)
    service, repository = _service(post)

    with pytest.raises(ForbiddenError):
        if operation == "update":
            await service.update_post(post.id, ANNA.id, "x", client_updated_at=OLD)
        else:
            await service.delete_post(post.id, ANNA.id, client_updated_at=OLD)
    assert repository.posts[post.id] == post


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg66_the_write_rate_limit_is_429_even_with_an_old_client_time(
    operation: str,
) -> None:
    post = _stored()
    service, repository = _service(post, limiter=FakeRateLimiter(allowed=False))

    with pytest.raises(RateLimitedError):
        if operation == "update":
            await service.update_post(post.id, ANNA.id, "x", client_updated_at=OLD)
        else:
            await service.delete_post(post.id, ANNA.id, client_updated_at=OLD)
    assert repository.posts[post.id] == post


# --- create with client_id ------------------------------------------------------


async def test_tg66_a_repeated_create_returns_the_post_of_its_client_id() -> None:
    service, repository = _service()
    client_id = uuid.uuid4()

    first = await service.create_post(EVENT.id, ANNA, "Hola", client_id=client_id)
    second = await service.create_post(EVENT.id, ANNA, "Hola", client_id=client_id)

    assert second.id == first.id
    assert list(repository.posts) == [first.id]


async def test_tg66_the_client_id_of_another_author_does_not_collide() -> None:
    service, repository = _service()
    client_id = uuid.uuid4()

    mine = await service.create_post(EVENT.id, ANNA, "Hola", client_id=client_id)
    theirs = await service.create_post(EVENT.id, BIEL, "Hola", client_id=client_id)

    assert mine.id != theirs.id
    assert len(repository.posts) == 2


async def test_tg66_creates_without_client_id_are_never_merged() -> None:
    service, repository = _service()

    await service.create_post(EVENT.id, ANNA, "Hola")
    await service.create_post(EVENT.id, ANNA, "Hola")

    assert len(repository.posts) == 2
