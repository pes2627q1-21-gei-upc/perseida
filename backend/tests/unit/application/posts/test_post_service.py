import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.posts.post_service import PostService
from app.application.shared.error_codes import (
    DATABASE_UNAVAILABLE,
    MEDIA_UNAVAILABLE,
    RATE_LIMITED,
)
from app.application.shared.errors import (
    ExternalServiceError,
    ForbiddenError,
    PayloadTooLargeError,
    RateLimitedError,
)
from app.domain.posts.errors import (
    IMAGE_TOO_LARGE,
    INVALID_IMAGE,
    POST_IMAGE_MAX_BYTES,
    POST_TEXT_EMPTY,
)
from app.domain.posts.models import Post, PostAuthor, PostRevision
from app.domain.shared.errors import NotFoundError, StaleWriteError, ValidationError
from app.domain.shared.moderation import ModerationStatus
from tests.fakes.events import FakeEventRepository
from tests.fakes.posts import FakeImageStore, FakePostRepository, FakeRateLimiter

EVENT_ID = uuid.uuid7()
AUTHOR_ID = uuid.uuid7()
OTHER_USER_ID = uuid.uuid7()
AUTHOR = PostAuthor(id=AUTHOR_ID, name="Sara Astrònoma")
OTHER_AUTHOR = PostAuthor(id=OTHER_USER_ID, name="Usuari No Autor")


class FakeEventRepoWithSingleEvent(FakeEventRepository):
    def __init__(self, valid_event_id: uuid.UUID) -> None:
        super().__init__()
        self._valid_event_id = valid_event_id

    async def exists(self, event_id: uuid.UUID) -> bool:
        return event_id == self._valid_event_id


@pytest.fixture
def event_repo() -> FakeEventRepoWithSingleEvent:
    return FakeEventRepoWithSingleEvent(valid_event_id=EVENT_ID)


@pytest.fixture
def post_repo() -> FakePostRepository:
    return FakePostRepository()


@pytest.fixture
def limiter() -> FakeRateLimiter:
    return FakeRateLimiter()


@pytest.fixture
def images() -> FakeImageStore:
    return FakeImageStore()


@pytest.fixture
def service(
    post_repo: FakePostRepository,
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
    images: FakeImageStore,
) -> PostService:
    return PostService(post_repo, event_repo, limiter, images)


# --- Creació de publicació (TG-628 criteri 1) ---


async def test_create_post_success(
    service: PostService, post_repo: FakePostRepository
) -> None:
    # TG-628 criteri 1: crea una publicació de la usuària autenticada
    post = await service.create_post(
        event_id=EVENT_ID,
        author=AUTHOR,
        text="  Observant la conjunció de Júpiter i Mart!  ",
    )

    assert post.id in post_repo.posts
    assert post.event_id == EVENT_ID
    assert post.author == AUTHOR
    assert post.text == "Observant la conjunció de Júpiter i Mart!"
    assert post.edited_at is None


async def test_create_post_fails_when_event_not_found(service: PostService) -> None:
    # TG-628 criteri 1: un esdeveniment inexistent dona 404
    missing_event_id = uuid.uuid7()
    with pytest.raises(NotFoundError) as exc:
        await service.create_post(
            event_id=missing_event_id,
            author=AUTHOR,
            text="Text vàlid",
        )
    assert exc.value.code == "EVENT_NOT_FOUND"


async def test_create_post_validates_domain_invariants(service: PostService) -> None:
    # TG-628 criteri 1: text invàlid dona 422 (ValidationError)
    with pytest.raises(ValidationError) as exc:
        await service.create_post(
            event_id=EVENT_ID,
            author=AUTHOR,
            text="   ",
        )
    assert exc.value.code == POST_TEXT_EMPTY


# --- Llistat paginat de publicacions (TG-628 criteri 2) ---


async def test_list_posts_newest_first_with_pagination(
    service: PostService, post_repo: FakePostRepository
) -> None:
    # TG-628 criteri 2: llista de la més nova a la més antiga paginades per cursor
    t0 = datetime(2026, 11, 1, 10, 0, tzinfo=UTC)
    t1 = t0 + timedelta(minutes=10)
    t2 = t0 + timedelta(minutes=20)

    p0 = Post.create(event_id=EVENT_ID, author=AUTHOR, text="Primer", now=t0)
    p1 = Post.create(event_id=EVENT_ID, author=AUTHOR, text="Segon", now=t1)
    p2 = Post.create(event_id=EVENT_ID, author=AUTHOR, text="Tercer", now=t2)
    for p in (p0, p1, p2):
        await post_repo.create(p)

    # Demanem límit 2
    page1 = await service.list_posts(event_id=EVENT_ID, limit=2, reader_id=AUTHOR_ID)
    assert len(page1.posts) == 2
    assert page1.posts[0].text == "Tercer"
    assert page1.posts[1].text == "Segon"
    assert page1.next_cursor is not None

    # Demanem la segona pàgina amb el cursor
    page2 = await service.list_posts(
        event_id=EVENT_ID, cursor=page1.next_cursor, limit=2, reader_id=AUTHOR_ID
    )
    assert len(page2.posts) == 1
    assert page2.posts[0].text == "Primer"
    assert page2.next_cursor is None


async def test_list_posts_fails_when_event_not_found(service: PostService) -> None:
    missing_event_id = uuid.uuid7()
    with pytest.raises(NotFoundError) as exc:
        await service.list_posts(event_id=missing_event_id, reader_id=AUTHOR_ID)
    assert exc.value.code == "EVENT_NOT_FOUND"


async def test_list_posts_rejects_invalid_cursor(service: PostService) -> None:
    with pytest.raises(ValidationError) as exc:
        await service.list_posts(
            event_id=EVENT_ID, cursor="cursor-corrupte-invalid", reader_id=AUTHOR_ID
        )
    assert exc.value.code == "INVALID_CURSOR"


# TG-81 (#711): qui llegeix veu les aprovades i les seves en qualsevol estat


async def test_tg81_t5_list_posts_shows_others_only_the_approved_posts(
    service: PostService, post_repo: FakePostRepository
) -> None:
    t0 = datetime(2026, 11, 1, 10, 0, tzinfo=UTC)
    approved, pending, in_review = (
        Post.create(
            event_id=EVENT_ID,
            author=AUTHOR,
            text=status.value,
            now=t0 + timedelta(minutes=n),
        ).model_copy(update={"moderation_status": status})
        for n, status in enumerate(
            (
                ModerationStatus.APPROVED,
                ModerationStatus.PENDING,
                ModerationStatus.IN_REVIEW,
            )
        )
    )
    for post in (approved, pending, in_review):
        await post_repo.create(post)

    for_other = await service.list_posts(event_id=EVENT_ID, reader_id=OTHER_USER_ID)
    for_author = await service.list_posts(event_id=EVENT_ID, reader_id=AUTHOR_ID)

    assert [p.id for p in for_other.posts] == [approved.id]
    assert [p.id for p in for_author.posts] == [in_review.id, pending.id, approved.id]


# --- Edició de publicació (TG-628 criteri 3) ---


async def test_update_post_success_for_author(
    service: PostService, post_repo: FakePostRepository
) -> None:
    # TG-628 criteri 3: només l'autora edita; TG-81: una publicació mai aprovada
    # substitueix el text i no es marca editada fins que s'aprova
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original")
    )

    updated = await service.update_post(
        post_id=post.id,
        author_id=AUTHOR_ID,
        new_text="Text modificat i millorat",
    )

    assert updated.text == "Text modificat i millorat"
    assert updated.edited_at is None
    stored = await post_repo.get_by_id(post.id)
    assert stored is not None
    assert stored.text == "Text modificat i millorat"


# --- Edició i moderació (TG-81 3/8): update_post fa servir submit_edit ---


class RecordingPostRepository(FakePostRepository):
    """FakePostRepository that records every post given to ``update``."""

    def __init__(self) -> None:
        super().__init__()
        self.updated: list[Post] = []

    async def update(self, post: Post, *, expected_version: int) -> Post:
        self.updated.append(post)
        return await super().update(post, expected_version=expected_version)


@pytest.fixture
def recording_repo() -> RecordingPostRepository:
    return RecordingPostRepository()


@pytest.fixture
def recording_service(
    recording_repo: RecordingPostRepository,
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
    images: FakeImageStore,
) -> PostService:
    return PostService(recording_repo, event_repo, limiter, images)


def _approved(text: str = "Text aprovat", *, version: int = 3) -> Post:
    return Post.create(event_id=EVENT_ID, author=AUTHOR, text=text).model_copy(
        update={"moderation_status": ModerationStatus.APPROVED, "version": version}
    )


async def test_tg81_editing_an_approved_post_keeps_its_text_and_holds_a_revision(
    recording_service: PostService, recording_repo: RecordingPostRepository
) -> None:
    post = await recording_repo.create(_approved())

    result = await recording_service.update_post(
        post_id=post.id, author_id=AUTHOR_ID, new_text="  Text nou  "
    )

    assert len(recording_repo.updated) == 1
    saved = recording_repo.updated[0]
    assert saved.text == "Text aprovat"
    assert saved.moderation_status is ModerationStatus.APPROVED
    assert saved.pending_revision == PostRevision(
        text="Text nou", status=ModerationStatus.PENDING
    )
    assert saved.version == 4
    assert saved.edited_at is None
    assert result == saved


@pytest.mark.parametrize(
    "status", [ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]
)
async def test_tg81_editing_a_never_approved_post_replaces_its_text(
    status: ModerationStatus,
    recording_service: PostService,
    recording_repo: RecordingPostRepository,
) -> None:
    post = await recording_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original").model_copy(
            update={"moderation_status": status, "version": 2}
        )
    )

    result = await recording_service.update_post(
        post_id=post.id, author_id=AUTHOR_ID, new_text="Text nou"
    )

    assert len(recording_repo.updated) == 1
    saved = recording_repo.updated[0]
    assert saved.text == "Text nou"
    assert saved.moderation_status is ModerationStatus.PENDING
    assert saved.pending_revision is None
    assert saved.version == 3
    assert saved.edited_at is None
    assert result == saved


@pytest.mark.parametrize(
    ("post", "same_text"),
    [
        pytest.param(
            Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original"),
            " Text original\n",
            id="pending",
        ),
        pytest.param(_approved(), "Text aprovat", id="approved"),
        pytest.param(
            _approved().model_copy(
                update={
                    "pending_revision": PostRevision(
                        text="Text en revisió", status=ModerationStatus.IN_REVIEW
                    )
                }
            ),
            "  Text en revisió",
            id="revisio-in_review",
        ),
    ],
)
async def test_tg81_resubmitting_the_latest_text_saves_nothing(
    post: Post,
    same_text: str,
    recording_service: PostService,
    recording_repo: RecordingPostRepository,
) -> None:
    await recording_repo.create(post)

    result = await recording_service.update_post(
        post_id=post.id, author_id=AUTHOR_ID, new_text=same_text
    )

    assert recording_repo.updated == []
    assert result == post
    assert recording_repo.posts[post.id] == post


async def test_tg81_an_invalid_edit_saves_nothing(
    recording_service: PostService, recording_repo: RecordingPostRepository
) -> None:
    post = await recording_repo.create(_approved())

    with pytest.raises(ValidationError) as exc:
        await recording_service.update_post(
            post_id=post.id, author_id=AUTHOR_ID, new_text="   "
        )

    assert exc.value.code == POST_TEXT_EMPTY
    assert recording_repo.updated == []


async def test_update_post_fails_with_forbidden_for_other_user(
    service: PostService, post_repo: FakePostRepository
) -> None:
    # TG-628 criteri 3: 403 si no és l'autora
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original")
    )

    with pytest.raises(ForbiddenError) as exc:
        await service.update_post(
            post_id=post.id,
            author_id=OTHER_USER_ID,
            new_text="Intent d'edició no autoritzada",
        )
    assert exc.value.code == "POST_FORBIDDEN"
    # El post original no s'ha modificat
    stored = await post_repo.get_by_id(post.id)
    assert stored is not None
    assert stored.text == "Text original"


async def test_update_post_fails_when_post_not_found(service: PostService) -> None:
    # TG-628 criteri 3: 404 si no existeix
    missing_post_id = uuid.uuid7()
    with pytest.raises(NotFoundError) as exc:
        await service.update_post(
            post_id=missing_post_id,
            author_id=AUTHOR_ID,
            new_text="Text",
        )
    assert exc.value.code == "POST_NOT_FOUND"


# --- Esborrat de publicació (TG-628 criteri 4) ---


async def test_delete_post_success_for_author(
    service: PostService, post_repo: FakePostRepository
) -> None:
    # TG-628 criteri 4: l'esborra; només ho pot fer l'autora
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Per esborrar")
    )

    await service.delete_post(post_id=post.id, author_id=AUTHOR_ID)

    assert await post_repo.get_by_id(post.id) is None


async def test_delete_post_fails_with_forbidden_for_other_user(
    service: PostService, post_repo: FakePostRepository
) -> None:
    # TG-628 criteri 4: 403 si no és l'autora
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="No esborrar")
    )

    with pytest.raises(ForbiddenError) as exc:
        await service.delete_post(post_id=post.id, author_id=OTHER_USER_ID)
    assert exc.value.code == "POST_FORBIDDEN"
    # El post continua existint
    assert await post_repo.get_by_id(post.id) is not None


async def test_delete_post_fails_when_post_not_found(service: PostService) -> None:
    # TG-628 criteri 4: 404 si no existeix
    missing_post_id = uuid.uuid7()
    with pytest.raises(NotFoundError) as exc:
        await service.delete_post(post_id=missing_post_id, author_id=AUTHOR_ID)
    assert exc.value.code == "POST_NOT_FOUND"


# --- Límit d'edició i esborrat per usuària (TG-645) ---


async def test_tg645_update_over_the_limit_is_rate_limited(
    service: PostService, post_repo: FakePostRepository, limiter: FakeRateLimiter
) -> None:
    # TG-645: superar el límit en editar dona RATE_LIMITED i no canvia res
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original")
    )
    limiter.allowed = False

    with pytest.raises(RateLimitedError) as exc:
        await service.update_post(
            post_id=post.id, author_id=AUTHOR_ID, new_text="Nou text"
        )

    assert exc.value.code == RATE_LIMITED
    assert post_repo.posts[post.id].text == "Text original"


async def test_tg645_delete_over_the_limit_is_rate_limited(
    service: PostService, post_repo: FakePostRepository, limiter: FakeRateLimiter
) -> None:
    # TG-645: superar el límit en esborrar dona RATE_LIMITED i el post es manté
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Es queda")
    )
    limiter.allowed = False

    with pytest.raises(RateLimitedError) as exc:
        await service.delete_post(post_id=post.id, author_id=AUTHOR_ID)

    assert exc.value.code == RATE_LIMITED
    assert post.id in post_repo.posts


async def test_tg645_under_the_limit_update_and_delete_count_by_author(
    service: PostService, post_repo: FakePostRepository, limiter: FakeRateLimiter
) -> None:
    # TG-645: per sota del límit funcionen i cada operació compta per author_id
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original")
    )

    updated = await service.update_post(
        post_id=post.id, author_id=AUTHOR_ID, new_text="Editat"
    )
    await service.delete_post(post_id=post.id, author_id=AUTHOR_ID)

    assert updated.text == "Editat"
    assert post.id not in post_repo.posts
    assert limiter.hits == [AUTHOR_ID, AUTHOR_ID]


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg645_the_limit_is_checked_before_looking_up_the_post(
    service: PostService, limiter: FakeRateLimiter, operation: str
) -> None:
    # TG-645: amb el límit esgotat, un post inexistent dona RATE_LIMITED (no 404)
    limiter.allowed = False
    missing_post_id = uuid.uuid7()

    with pytest.raises(RateLimitedError):
        if operation == "update":
            await service.update_post(
                post_id=missing_post_id, author_id=AUTHOR_ID, new_text="Text"
            )
        else:
            await service.delete_post(post_id=missing_post_id, author_id=AUTHOR_ID)


@pytest.mark.parametrize("operation", ["update", "delete"])
async def test_tg645_the_limit_is_checked_before_ownership(
    service: PostService,
    post_repo: FakePostRepository,
    limiter: FakeRateLimiter,
    operation: str,
) -> None:
    # TG-645: amb el límit esgotat, un post ajeno tampoc arriba a POST_FORBIDDEN
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="De l'autora")
    )
    limiter.allowed = False

    with pytest.raises(RateLimitedError):
        if operation == "update":
            await service.update_post(
                post_id=post.id, author_id=OTHER_USER_ID, new_text="Text"
            )
        else:
            await service.delete_post(post_id=post.id, author_id=OTHER_USER_ID)

    assert limiter.hits == [OTHER_USER_ID]


async def test_tg645_limiter_unavailable_fails_open_with_a_warning(
    service: PostService,
    post_repo: FakePostRepository,
    limiter: FakeRateLimiter,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-645: si el limitador falla (Redis caigut) l'operació continua i es registra
    post = await post_repo.create(
        Post.create(event_id=EVENT_ID, author=AUTHOR, text="Text original")
    )
    limiter.fails = True

    with caplog.at_level(logging.WARNING, logger="app.application.posts.post_service"):
        updated = await service.update_post(
            post_id=post.id, author_id=AUTHOR_ID, new_text="Editat"
        )
        await service.delete_post(post_id=post.id, author_id=AUTHOR_ID)

    assert updated.text == "Editat"
    assert post.id not in post_repo.posts
    warnings = [
        r
        for r in caplog.records
        if r.name == "app.application.posts.post_service"
        and r.levelno == logging.WARNING
    ]
    assert len(warnings) == 2


async def test_tg645_list_reads_do_not_use_the_limiter(
    service: PostService, post_repo: FakePostRepository, limiter: FakeRateLimiter
) -> None:
    # TG-645 / TG-859: el límit aplica a les escriptures (POST/PATCH/DELETE),
    # mai a les lectures (list_posts, list_feed).
    await post_repo.create(Post.create(event_id=EVENT_ID, author=AUTHOR, text="Hola"))
    limiter.allowed = False

    event_page = await service.list_posts(event_id=EVENT_ID, reader_id=AUTHOR_ID)
    feed_page = await service.list_feed(reader_id=AUTHOR_ID)

    assert len(event_page.posts) == 1
    assert len(feed_page.posts) == 1
    assert limiter.hits == []


# --- Imatge de la publicació (TG-96) ---

PHOTO = b"jpeg bytes"


class FailingPostRepository(FakePostRepository):
    async def create(self, post: Post) -> Post:
        raise ExternalServiceError(DATABASE_UNAVAILABLE)


async def test_tg96_a_post_created_with_an_image_keeps_its_stored_path(
    service: PostService, post_repo: FakePostRepository, images: FakeImageStore
) -> None:
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)

    [(path, data)] = images.files.items()
    assert data == PHOTO
    assert post.image_path == path
    assert post_repo.posts[post.id].image_path == path


async def test_tg96_a_post_without_image_stores_nothing(
    service: PostService, images: FakeImageStore
) -> None:
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna")

    assert post.image_path is None
    assert images.files == {}


async def test_tg96_an_image_over_5_mb_is_too_large_and_is_not_stored(
    service: PostService, post_repo: FakePostRepository, images: FakeImageStore
) -> None:
    with pytest.raises(PayloadTooLargeError) as caught:
        await service.create_post(
            EVENT_ID, AUTHOR, "Lluna", image=b"x" * (POST_IMAGE_MAX_BYTES + 1)
        )

    assert caught.value.code == IMAGE_TOO_LARGE
    assert images.files == {}
    assert post_repo.posts == {}


async def test_tg96_an_image_of_exactly_5_mb_is_accepted(
    service: PostService, images: FakeImageStore
) -> None:
    await service.create_post(
        EVENT_ID, AUTHOR, "Lluna", image=b"x" * POST_IMAGE_MAX_BYTES
    )

    assert len(images.files) == 1


async def test_tg96_an_invalid_image_creates_no_post(
    post_repo: FakePostRepository,
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
) -> None:
    service = PostService(post_repo, event_repo, limiter, FakeImageStore(invalid=True))

    with pytest.raises(ValidationError) as caught:
        await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)

    assert caught.value.code == INVALID_IMAGE
    assert post_repo.posts == {}


@pytest.mark.parametrize(
    ("event_id", "text"), [(uuid.uuid7(), "Lluna"), (EVENT_ID, "   ")]
)
async def test_tg96_the_image_is_not_stored_when_the_post_cannot_be_created(
    service: PostService, images: FakeImageStore, event_id: uuid.UUID, text: str
) -> None:
    # Unknown event or empty text: nothing is written to the media volume.
    with pytest.raises((NotFoundError, ValidationError)):
        await service.create_post(event_id, AUTHOR, text, image=PHOTO)

    assert images.files == {}


async def test_tg96_the_stored_image_is_removed_when_the_post_is_not_saved(
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
    images: FakeImageStore,
) -> None:
    service = PostService(FailingPostRepository(), event_repo, limiter, images)

    with pytest.raises(ExternalServiceError):
        await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)

    assert images.files == {}
    assert len(images.deleted) == 1


async def test_tg96_deleting_a_post_deletes_its_image(
    service: PostService, post_repo: FakePostRepository, images: FakeImageStore
) -> None:
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)

    await service.delete_post(post.id, AUTHOR_ID)

    assert post_repo.posts == {}
    assert images.deleted == [post.image_path]


async def test_tg96_deleting_a_post_without_image_touches_no_file(
    service: PostService, images: FakeImageStore
) -> None:
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna")

    await service.delete_post(post.id, AUTHOR_ID)

    assert images.deleted == []


async def test_tg96_a_post_whose_image_cannot_be_removed_is_not_deleted(
    post_repo: FakePostRepository,
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
) -> None:
    # Review of PR #252: deleting the row first would leave the file public with no
    # path left to retry. The post stays, so deleting it again removes both.
    images = FakeImageStore(fails_delete=True)
    service = PostService(post_repo, event_repo, limiter, images)
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)

    with pytest.raises(ExternalServiceError) as caught:
        await service.delete_post(post.id, AUTHOR_ID)

    assert caught.value.code == MEDIA_UNAVAILABLE
    assert post.id in post_repo.posts


async def test_tg96_deleting_again_after_the_image_failed_removes_post_and_image(
    post_repo: FakePostRepository,
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
) -> None:
    images = FakeImageStore(fails_delete=True)
    service = PostService(post_repo, event_repo, limiter, images)
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)
    with pytest.raises(ExternalServiceError):
        await service.delete_post(post.id, AUTHOR_ID)

    images.fails_delete = False
    await service.delete_post(post.id, AUTHOR_ID)

    assert post_repo.posts == {}
    assert images.files == {}


async def test_tg96_editing_a_post_keeps_its_image(
    service: PostService, images: FakeImageStore
) -> None:
    post = await service.create_post(EVENT_ID, AUTHOR, "Lluna", image=PHOTO)

    edited = await service.update_post(post.id, AUTHOR_ID, "Lluna plena")

    assert edited.image_path == post.image_path
    assert images.deleted == []


# --- Edicions concurrents de la mateixa versió (TG-81 4/8, carrera) ---


async def test_tg81_c6_an_edit_is_saved_against_the_version_the_service_read(
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
    images: FakeImageStore,
) -> None:
    repo = FakePostRepository()
    post = await repo.create(_approved(version=3))
    service = PostService(repo, event_repo, limiter, images)

    updated = await service.update_post(
        post_id=post.id, author_id=AUTHOR_ID, new_text="Text nou"
    )

    assert updated.version == 4
    assert (await repo.get_by_id(post.id)) == updated


async def test_tg81_c6_a_second_edit_read_from_the_same_version_is_stale(
    event_repo: FakeEventRepoWithSingleEvent,
    limiter: FakeRateLimiter,
    images: FakeImageStore,
) -> None:
    # Two requests of the author read version 3 before either writes.
    repo = FakePostRepository()
    post = await repo.create(_approved(version=3))
    service = PostService(repo, event_repo, limiter, images)
    first = await service.update_post(
        post_id=post.id, author_id=AUTHOR_ID, new_text="Text A"
    )

    async def read_before_the_first_write(
        post_id: uuid.UUID, *, reader_id: uuid.UUID | None = None
    ) -> Post | None:
        return post

    repo.get_by_id = read_before_the_first_write  # type: ignore[method-assign]
    with pytest.raises(StaleWriteError):
        await service.update_post(
            post_id=post.id, author_id=AUTHOR_ID, new_text="Text B"
        )

    assert repo.posts[post.id] == first
