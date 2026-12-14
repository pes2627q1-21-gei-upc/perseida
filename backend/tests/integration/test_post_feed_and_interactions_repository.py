"""PostgreSQL integration tests for feed, likes, and comments repositories (TG-859)."""

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.domain.posts.models import Post, PostAuthor, PostComment, PostEventTag
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.events.repository import SqlEventRepository
from app.infrastructure.posts.repository import (
    SqlPostCommentRepository,
    SqlPostLikeRepository,
    SqlPostRepository,
)
from app.infrastructure.users.repository import SqlUserRepository
from tests.integration.test_post_repository import (  # noqa: F401
    _create_test_event,
    _create_test_user,
    _migrated,
    _preexisting_data_is_kept,
    event_repo,
    post_repo,
    session_factory,
    user_repo,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

NOW = datetime(2026, 12, 14, 21, 0, 0, tzinfo=UTC)


@pytest.fixture
def like_repo(
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> SqlPostLikeRepository:
    return SqlPostLikeRepository(session_factory)


@pytest.fixture
def comment_repo(
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> SqlPostCommentRepository:
    return SqlPostCommentRepository(session_factory)


def _approved_post(
    *,
    author: PostAuthor,
    event_id: uuid.UUID | None = None,
    text_body: str = "Observació del cel nocturn",
    created_at: datetime = NOW,
    status: ModerationStatus = ModerationStatus.APPROVED,
) -> Post:
    return Post.create(
        event_id=event_id,
        author=author,
        text=text_body,
        now=created_at,
    ).model_copy(update={"moderation_status": status})


async def test_tg859_create_and_get_post_without_event(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
) -> None:
    """TG-859: a standalone post persists with event_id=None and event=None."""
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Estel")
    author = PostAuthor(id=user.id, name=user.display_name)
    post = _approved_post(author=author, event_id=None, text_body="Cel net al Montsec")

    created = await post_repo.create(post)
    fetched = await post_repo.get_by_id(post.id)

    assert created.event_id is None
    assert created.event is None
    assert fetched is not None
    assert fetched.event_id is None
    assert fetched.event is None
    assert fetched.likes_count == 0
    assert fetched.liked_by_me is False
    assert fetched.comments_count == 0


async def test_tg859_create_and_get_post_with_event_returns_event_tag(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    """TG-859: a post linked to an event carries PostEventTag(id, title)."""
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Estel")
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name=user.display_name)
    post = _approved_post(author=author, event_id=event.id, text_body="Perseides!")

    created = await post_repo.create(post)
    fetched = await post_repo.get_by_id(post.id)
    expected_tag = PostEventTag(id=event.id, title=event.title)

    assert created.event_id == event.id
    assert created.event == expected_tag
    assert fetched is not None
    assert fetched.event == expected_tag


async def test_tg859_list_feed_merges_posts_in_desc_order_and_paginates(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    """TG-859: list_feed merges standalone and event posts ordered newest first."""
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Oriol")
    reader = await _create_test_user(
        user_repo, f"post-{uuid.uuid4()}@test.cat", "Núria"
    )
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name=user.display_name)
    expected_tag = PostEventTag(id=event.id, title=event.title)

    created_posts: list[Post] = []
    for i in range(5):
        p = _approved_post(
            author=author,
            event_id=event.id if i % 2 == 1 else None,
            text_body=f"Publicació {i}",
            created_at=NOW + timedelta(minutes=i),
        )
        await post_repo.create(p)
        created_posts.append(p)

    page1 = await post_repo.list_feed(limit=2, reader_id=reader.id)
    assert [p.id for p in page1.posts] == [created_posts[4].id, created_posts[3].id]
    assert page1.posts[0].event is None
    assert page1.posts[1].event == expected_tag
    assert page1.next_cursor is not None

    page2 = await post_repo.list_feed(
        before=page1.next_cursor, limit=2, reader_id=reader.id
    )
    assert [p.id for p in page2.posts] == [created_posts[2].id, created_posts[1].id]
    assert page2.posts[0].event is None
    assert page2.posts[1].event == expected_tag
    assert page2.next_cursor is not None

    page3 = await post_repo.list_feed(
        before=page2.next_cursor, limit=2, reader_id=reader.id
    )
    assert [p.id for p in page3.posts] == [created_posts[0].id]
    assert page3.next_cursor is None


async def test_tg859_list_feed_enforces_moderation_visibility_and_hides_hidden_posts(
    post_repo: SqlPostRepository,  # noqa: F811
    user_repo: SqlUserRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    """TG-859: list_feed shows unapproved posts only to author and excludes hidden."""
    author_user = await _create_test_user(
        user_repo, f"post-{uuid.uuid4()}@test.cat", "Autora"
    )
    other_user = await _create_test_user(
        user_repo, f"post-{uuid.uuid4()}@test.cat", "Lectora"
    )
    author = PostAuthor(id=author_user.id, name=author_user.display_name)

    approved = _approved_post(
        author=author, status=ModerationStatus.APPROVED, created_at=NOW
    )
    pending = _approved_post(
        author=author,
        status=ModerationStatus.PENDING,
        created_at=NOW + timedelta(minutes=1),
    )
    in_review = _approved_post(
        author=author,
        status=ModerationStatus.IN_REVIEW,
        created_at=NOW + timedelta(minutes=2),
    )
    rejected = _approved_post(
        author=author,
        status=ModerationStatus.REJECTED,
        created_at=NOW + timedelta(minutes=3),
    )
    hidden = _approved_post(
        author=author,
        status=ModerationStatus.APPROVED,
        created_at=NOW + timedelta(minutes=4),
    )
    for post in (approved, pending, in_review, rejected, hidden):
        await post_repo.create(post)

    async with session_factory() as session:
        await session.execute(
            text("UPDATE posts SET hidden_at = :now WHERE id = :id"),
            {"now": NOW, "id": hidden.id},
        )
        await session.commit()

    other_page = await post_repo.list_feed(reader_id=other_user.id)
    assert [p.id for p in other_page.posts] == [approved.id]

    author_page = await post_repo.list_feed(reader_id=author_user.id)
    assert [p.id for p in author_page.posts] == [
        rejected.id,
        in_review.id,
        pending.id,
        approved.id,
    ]


async def test_tg859_likes_are_idempotent_and_reflected_in_feed_and_event(
    post_repo: SqlPostRepository,  # noqa: F811
    like_repo: SqlPostLikeRepository,
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    """TG-859: SqlPostLikeRepository add/remove are idempotent and update counts."""
    user1 = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "U1")
    user2 = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "U2")
    user3 = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "U3")
    event = await _create_test_event(event_repo)
    post = _approved_post(
        author=PostAuthor(id=user1.id, name=user1.display_name),
        event_id=event.id,
    )
    await post_repo.create(post)

    r1 = await like_repo.add(post.id, user1.id)
    assert (r1.likes_count, r1.liked_by_me) == (1, True)

    r2 = await like_repo.add(post.id, user1.id)
    assert (r2.likes_count, r2.liked_by_me) == (1, True)

    r3 = await like_repo.add(post.id, user2.id)
    assert (r3.likes_count, r3.liked_by_me) == (2, True)

    feed_u1 = await post_repo.list_feed(reader_id=user1.id)
    assert feed_u1.posts[0].likes_count == 2
    assert feed_u1.posts[0].liked_by_me is True

    event_u3 = await post_repo.list_by_event(event.id, reader_id=user3.id)
    assert event_u3.posts[0].likes_count == 2
    assert event_u3.posts[0].liked_by_me is False

    r4 = await like_repo.remove(post.id, user1.id)
    assert (r4.likes_count, r4.liked_by_me) == (1, False)

    r5 = await like_repo.remove(post.id, user1.id)
    assert (r5.likes_count, r5.liked_by_me) == (1, False)

    feed_u1_after = await post_repo.list_feed(reader_id=user1.id)
    assert feed_u1_after.posts[0].likes_count == 1
    assert feed_u1_after.posts[0].liked_by_me is False


async def test_tg859_comments_crud_pagination_and_post_comments_count(
    post_repo: SqlPostRepository,  # noqa: F811
    comment_repo: SqlPostCommentRepository,
    user_repo: SqlUserRepository,  # noqa: F811
    event_repo: SqlEventRepository,  # noqa: F811
) -> None:
    """TG-859: SqlPostCommentRepository supports CRUD, cursor pagination, and counts."""
    user = await _create_test_user(
        user_repo, f"post-{uuid.uuid4()}@test.cat", "Comentadora"
    )
    event = await _create_test_event(event_repo)
    author = PostAuthor(id=user.id, name=user.display_name)
    post1 = _approved_post(author=author, event_id=event.id, created_at=NOW)
    post2 = _approved_post(
        author=author, event_id=None, created_at=NOW + timedelta(minutes=1)
    )
    await post_repo.create(post1)
    await post_repo.create(post2)

    assert await comment_repo.get_by_id(uuid.uuid7()) is None

    created_comments: list[PostComment] = []
    for i in range(4):
        c = PostComment.create(
            post_id=post1.id,
            author=author,
            text=f"Comentari {i}",
            now=NOW + timedelta(minutes=i),
        )
        stored = await comment_repo.create(c)
        assert stored.id == c.id
        assert stored.author.name == "Comentadora"
        created_comments.append(stored)

    other_comment = await comment_repo.create(
        PostComment.create(post_id=post2.id, author=author, text="Altre post", now=NOW)
    )

    fetched = await comment_repo.get_by_id(created_comments[0].id)
    assert fetched is not None
    assert fetched.text == "Comentari 0"
    assert fetched.author == author

    page1 = await comment_repo.list_by_post(post1.id, limit=2)
    assert [c.id for c in page1.comments] == [
        created_comments[3].id,
        created_comments[2].id,
    ]
    assert page1.next_cursor is not None

    page2 = await comment_repo.list_by_post(post1.id, before=page1.next_cursor, limit=2)
    assert [c.id for c in page2.comments] == [
        created_comments[1].id,
        created_comments[0].id,
    ]
    assert page2.next_cursor is None

    feed_page = await post_repo.list_feed(reader_id=user.id)
    counts_by_id = {p.id: p.comments_count for p in feed_page.posts}
    assert counts_by_id[post1.id] == 4
    assert counts_by_id[post2.id] == 1

    event_page = await post_repo.list_by_event(event.id, reader_id=user.id)
    assert event_page.posts[0].comments_count == 4

    await comment_repo.delete(created_comments[0].id)
    assert await comment_repo.get_by_id(created_comments[0].id) is None
    assert await comment_repo.get_by_id(other_comment.id) is not None

    event_page_after = await post_repo.list_by_event(event.id, reader_id=user.id)
    assert event_page_after.posts[0].comments_count == 3


async def test_tg859_deleting_post_cascades_likes_and_comments(
    post_repo: SqlPostRepository,  # noqa: F811
    like_repo: SqlPostLikeRepository,
    comment_repo: SqlPostCommentRepository,
    user_repo: SqlUserRepository,  # noqa: F811
    session_factory: async_sessionmaker[AsyncSession],  # noqa: F811
) -> None:
    """TG-859: deleting a post cascades removal of its likes and comments."""
    user = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Laia")
    author = PostAuthor(id=user.id, name=user.display_name)
    post = _approved_post(author=author, event_id=None)
    await post_repo.create(post)

    await like_repo.add(post.id, user.id)
    comment = await comment_repo.create(
        PostComment.create(post_id=post.id, author=author, text="Adeu", now=NOW)
    )

    await post_repo.delete(post.id)

    assert await comment_repo.get_by_id(comment.id) is None
    async with session_factory() as session:
        likes_left = (
            await session.execute(
                text("SELECT COUNT(*) FROM post_likes WHERE post_id = :id"),
                {"id": post.id},
            )
        ).scalar_one()
        comments_left = (
            await session.execute(
                text("SELECT COUNT(*) FROM post_comments WHERE post_id = :id"),
                {"id": post.id},
            )
        ).scalar_one()
    assert likes_left == 0
    assert comments_left == 0


async def test_tg859_get_by_id_reflects_liked_by_me_for_reader_id(
    post_repo: SqlPostRepository,  # noqa: F811
    like_repo: SqlPostLikeRepository,
    user_repo: SqlUserRepository,  # noqa: F811
) -> None:
    """TG-859: get_by_id(post_id, reader_id=...) sets liked_by_me for that reader."""
    author_user = await _create_test_user(
        user_repo, f"post-{uuid.uuid4()}@test.cat", "Autora"
    )
    liker = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Liker")
    other = await _create_test_user(user_repo, f"post-{uuid.uuid4()}@test.cat", "Other")
    post = _approved_post(
        author=PostAuthor(id=author_user.id, name=author_user.display_name),
        event_id=None,
    )
    await post_repo.create(post)
    await like_repo.add(post.id, liker.id)

    for_liker = await post_repo.get_by_id(post.id, reader_id=liker.id)
    for_other = await post_repo.get_by_id(post.id, reader_id=other.id)

    assert for_liker is not None
    assert (for_liker.likes_count, for_liker.liked_by_me) == (1, True)
    assert for_other is not None
    assert (for_other.likes_count, for_other.liked_by_me) == (1, False)


async def test_tg859_idempotent_create_returns_liked_by_me_when_author_already_liked(
    post_repo: SqlPostRepository,  # noqa: F811
    like_repo: SqlPostLikeRepository,
    user_repo: SqlUserRepository,  # noqa: F811
) -> None:
    """TG-859: idempotent create resend returns liked_by_me=True if author liked it."""
    author_user = await _create_test_user(
        user_repo, f"post-{uuid.uuid4()}@test.cat", "Autora"
    )
    author = PostAuthor(id=author_user.id, name=author_user.display_name)
    client_id = uuid.uuid7()
    first = Post.create(
        event_id=None,
        author=author,
        text="Publicació idempotent",
        client_id=client_id,
        now=NOW,
    ).model_copy(update={"moderation_status": ModerationStatus.APPROVED})
    await post_repo.create(first)
    await like_repo.add(first.id, author_user.id)

    duplicate = Post.create(
        event_id=None,
        author=author,
        text="Reenviament",
        client_id=client_id,
        now=NOW + timedelta(seconds=5),
    )
    returned = await post_repo.create(duplicate)

    assert returned.id == first.id
    assert (returned.likes_count, returned.liked_by_me) == (1, True)
