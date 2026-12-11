import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.domain.events.models import AstronomicalEvent, EventCategory
from app.domain.posts.models import Post, PostAuthor
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.repository import SqlPostRepository
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.isolation import row_counts
from tests.integration.moderation_queue_cleanup import queued_rows_removed

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 11, 17, 10, 0, 0, tzinfo=UTC)
# The users and events of these tests; their posts go with them (ON DELETE CASCADE).
DELETE_OWN_ROWS = (
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE 'post-%@test.cat')"
    ),
    text("DELETE FROM users WHERE email LIKE 'post-%@test.cat'"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE 'test-event-%'"),
)


@pytest.fixture(scope="module")
def _migrated() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_migrated: None) -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def session_factory(
    _migrated: None,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(DatabaseSettings().database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as session:
            await session.execute(text("TRUNCATE posts CASCADE"))
            await session.commit()
        # Saving a post queues it (TG-81); the queue has no FK, so its rows go by hand.
        async with queued_rows_removed("post"):
            yield factory
    finally:
        # Leave no users behind: other modules count every row of ``users``.
        async with factory() as session:
            for statement in DELETE_OWN_ROWS:
                await session.execute(statement)
            await session.commit()
        await engine.dispose()


@pytest.fixture
def post_repo(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlPostRepository:
    return SqlPostRepository(session_factory)


@pytest.fixture
def user_repo(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlUserRepository:
    return SqlUserRepository(session_factory)


@pytest.fixture
def event_repo(
    session_factory: async_sessionmaker[AsyncSession],
) -> SqlEventRepository:
    return SqlEventRepository(session_factory)


async def _create_test_user(
    user_repo: SqlUserRepository, email: str, name: str | None
) -> User:
    user = User.create(google_sub=f"sub-{uuid.uuid4()}", email=email, display_name=name)
    return await user_repo.add(user)


async def _create_test_event(event_repo: SqlEventRepository) -> AstronomicalEvent:
    from app.domain.events.models import EventDraft, EventSourceName

    draft = EventDraft(
        source=EventSourceName.CATALOG,
        external_id=f"test-event-{uuid.uuid4()}",
        title="Pluja d'estels Perseides",
        summary="Observació de meteors",
        category=EventCategory.METEOR_SHOWER,
        starts_at=NOW,
        ends_at=NOW + timedelta(hours=4),
    )
    await event_repo.upsert_many([draft])
    events = await event_repo.list_between(
        NOW - timedelta(days=1), NOW + timedelta(days=1)
    )
    return events[0]


async def test_create_and_get_post(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Laia")
    event = await _create_test_event(event_repo)

    author = PostAuthor(id=user.id, name=user.display_name)
    post = Post.create(event_id=event.id, author=author, text="Primera observació!")

    created = await post_repo.create(post)
    assert created.id == post.id

    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.id == post.id
    assert fetched.event_id == event.id
    assert fetched.author.id == user.id
    assert fetched.author.name == "Laia"
    assert fetched.text == "Primera observació!"
    assert fetched.edited_at is None


async def test_update_post(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Marc")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name="Marc")
    post = await post_repo.create(
        Post.create(event_id=event.id, author=author, text="Borrador")
    )

    updated = post.submit_edit("Versió corregida")
    await post_repo.update(updated, expected_version=post.version)

    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.text == "Versió corregida"
    assert fetched.version == 2
    # Never approved: the text is replaced and it is not marked edited (TG-81).
    assert fetched.edited_at is None


async def test_delete_post(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Oriol")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name="Oriol")
    post = await post_repo.create(
        Post.create(event_id=event.id, author=author, text="A esborrar")
    )

    await post_repo.delete(post.id)
    assert await post_repo.get_by_id(post.id) is None


async def test_list_by_event_cursor_pagination(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Aina")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name="Aina")

    p1 = await post_repo.create(
        Post.create(event_id=event.id, author=author, text="1", now=NOW)
    )
    p2 = await post_repo.create(
        Post.create(
            event_id=event.id, author=author, text="2", now=NOW + timedelta(seconds=1)
        )
    )
    p3 = await post_repo.create(
        Post.create(
            event_id=event.id, author=author, text="3", now=NOW + timedelta(seconds=2)
        )
    )

    page1 = await post_repo.list_by_event(event_id=event.id, limit=2, reader_id=user.id)
    assert len(page1.posts) == 2
    assert page1.posts[0].id == p3.id
    assert page1.posts[1].id == p2.id
    assert page1.next_cursor is not None

    page2 = await post_repo.list_by_event(
        event_id=event.id, before=page1.next_cursor, limit=2, reader_id=user.id
    )
    assert len(page2.posts) == 1
    assert page2.posts[0].id == p1.id
    assert page2.next_cursor is None


async def test_cursor_breaks_ties_of_the_same_instant_by_id(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Aina")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name="Aina")
    created = [
        await post_repo.create(
            Post.create(event_id=event.id, author=author, text=str(n), now=NOW)
        )
        for n in range(3)
    ]
    expected = sorted((post.id for post in created), reverse=True)

    seen: list[uuid.UUID] = []
    cursor = None
    while True:
        page = await post_repo.list_by_event(
            event_id=event.id, before=cursor, limit=1, reader_id=user.id
        )
        seen += [post.id for post in page.posts]
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert seen == expected


async def test_an_author_without_display_name_is_read_without_name(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    # El correu no surt mai com a nom public (TG-628, dades personals)
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", None)
    event = await _create_test_event(event_repo)
    post = Post.create(
        event_id=event.id, author=PostAuthor(id=user.id, name=None), text="Hola"
    )
    await post_repo.create(post)

    fetched = await post_repo.get_by_id(post.id)
    page = await post_repo.list_by_event(event.id, reader_id=user.id)

    assert fetched is not None
    assert fetched.author.name is None
    assert [p.author.name for p in page.posts if p.id == post.id] == [None]


async def test_tg96_the_path_of_the_image_is_stored_and_read_back(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Pau")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name="Pau")
    with_image = await post_repo.create(
        Post.create(
            event_id=event.id, author=author, text="Saturn", image_path="posts/s.jpg"
        )
    )
    without = await post_repo.create(
        Post.create(event_id=event.id, author=author, text="Núvols")
    )

    fetched = await post_repo.get_by_id(with_image.id)
    page = await post_repo.list_by_event(event.id, reader_id=user.id)

    assert fetched is not None
    assert fetched.image_path == "posts/s.jpg"
    assert {p.id: p.image_path for p in page.posts} == {
        with_image.id: "posts/s.jpg",
        without.id: None,
    }


async def test_tg96_editing_the_text_keeps_the_image(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Pau")
    event = await _create_test_event(event_repo)
    post = await post_repo.create(
        Post.create(
            event_id=event.id,
            author=PostAuthor(id=user.id, name="Pau"),
            text="Saturn",
            image_path="posts/s.jpg",
        )
    )

    await post_repo.update(
        post.submit_edit("Saturn i els anells"), expected_version=post.version
    )

    fetched = await post_repo.get_by_id(post.id)
    assert fetched is not None
    assert fetched.image_path == "posts/s.jpg"


# --- hidden by moderation: TG-740 criteri 3 ------------------------------------


async def _hide(factory: async_sessionmaker[AsyncSession], post: Post) -> None:
    async with factory() as session:
        await session.execute(
            text("UPDATE posts SET hidden_at = now() WHERE id = :id"), {"id": post.id}
        )
        await session.commit()


async def test_tg740_a_hidden_post_is_not_found(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # Not found for everyone, its author too: editing and deleting it answer 404.
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Aina")
    event = await _create_test_event(event_repo)
    post = await post_repo.create(
        Post.create(
            event_id=event.id, author=PostAuthor(id=user.id, name="Aina"), text="1"
        )
    )

    await _hide(session_factory, post)

    assert await post_repo.get_by_id(post.id) is None


async def test_tg740_a_hidden_post_leaves_the_list_of_the_event(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Aina")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name="Aina")
    hidden = await post_repo.create(
        Post.create(event_id=event.id, author=author, text="1", now=NOW)
    )
    visible = await post_repo.create(
        Post.create(
            event_id=event.id, author=author, text="2", now=NOW + timedelta(seconds=1)
        )
    )

    await _hide(session_factory, hidden)

    page = await post_repo.list_by_event(event_id=event.id, limit=10, reader_id=user.id)
    assert [post.id for post in page.posts] == [visible.id]


# --- TG-81 (#711): the others read only the approved posts; the author, all hers ---


async def _post_in(
    post_repo: SqlPostRepository,
    event: AstronomicalEvent,
    user: User,
    status: ModerationStatus,
    seconds: int,
) -> Post:
    post = Post.create(
        event_id=event.id,
        author=PostAuthor(id=user.id, name=user.display_name),
        text=f"{status.value} {seconds}",
        now=NOW + timedelta(seconds=seconds),
    )
    return await post_repo.create(post.model_copy(update={"moderation_status": status}))


async def test_tg81_t5_the_others_read_only_approved_posts_and_the_author_all_hers(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    ana = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Ana")
    bob = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Bob")
    event = await _create_test_event(event_repo)
    ana_approved = await _post_in(post_repo, event, ana, ModerationStatus.APPROVED, 1)
    ana_pending = await _post_in(post_repo, event, ana, ModerationStatus.PENDING, 2)
    ana_review = await _post_in(post_repo, event, ana, ModerationStatus.IN_REVIEW, 3)
    bob_approved = await _post_in(post_repo, event, bob, ModerationStatus.APPROVED, 4)
    bob_pending = await _post_in(post_repo, event, bob, ModerationStatus.PENDING, 5)

    for_bob = await post_repo.list_by_event(event.id, reader_id=bob.id)
    for_ana = await post_repo.list_by_event(event.id, reader_id=ana.id)

    assert [p.id for p in for_bob.posts] == [
        bob_pending.id,
        bob_approved.id,
        ana_approved.id,
    ]
    assert [p.id for p in for_ana.posts] == [
        bob_approved.id,
        ana_review.id,
        ana_pending.id,
        ana_approved.id,
    ]


async def test_tg81_t5_a_post_hidden_from_the_reader_takes_no_place_in_the_page(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    # The filter is in the query: the limit and the cursor count visible posts only.
    ana = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Ana")
    bob = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Bob")
    event = await _create_test_event(event_repo)
    oldest = await _post_in(post_repo, event, ana, ModerationStatus.APPROVED, 1)
    await _post_in(post_repo, event, ana, ModerationStatus.PENDING, 2)
    middle = await _post_in(post_repo, event, ana, ModerationStatus.APPROVED, 3)
    await _post_in(post_repo, event, ana, ModerationStatus.IN_REVIEW, 4)
    newest = await _post_in(post_repo, event, ana, ModerationStatus.APPROVED, 5)

    first = await post_repo.list_by_event(event.id, limit=2, reader_id=bob.id)
    second = await post_repo.list_by_event(
        event.id, before=first.next_cursor, limit=2, reader_id=bob.id
    )

    assert [p.id for p in first.posts] == [newest.id, middle.id]
    assert first.next_cursor is not None
    assert [p.id for p in second.posts] == [oldest.id]
    assert second.next_cursor is None


async def test_tg81_t5_an_approved_post_with_an_edit_in_review_shows_the_approved_text(
    post_repo: SqlPostRepository,
    user_repo: SqlUserRepository,
    event_repo: SqlEventRepository,
) -> None:
    ana = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Ana")
    bob = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Bob")
    event = await _create_test_event(event_repo)
    post = await _post_in(post_repo, event, ana, ModerationStatus.APPROVED, 1)
    await post_repo.update(
        post.submit_edit("Text nou encara en revisio"), expected_version=post.version
    )

    page = await post_repo.list_by_event(event.id, reader_id=bob.id)

    assert [(p.id, p.text) for p in page.posts] == [(post.id, post.text)]
