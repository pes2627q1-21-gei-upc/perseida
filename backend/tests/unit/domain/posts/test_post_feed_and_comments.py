"""Domain rules for the general posts feed, likes, and comments (TG-859)."""

import uuid
from datetime import UTC, datetime

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.domain.posts.errors import (
    COMMENT_FORBIDDEN,
    COMMENT_MAX_LENGTH,
    COMMENT_NOT_FOUND,
    COMMENT_TEXT_EMPTY,
    COMMENT_TEXT_TOO_LONG,
)
from app.domain.posts.models import (
    CommentCursor,
    CommentRepositoryPage,
    Post,
    PostAuthor,
    PostComment,
    PostEventTag,
    PostLikeResult,
)
from app.domain.shared.errors import ValidationError

NOW = datetime(2026, 12, 14, 21, 0, tzinfo=UTC)
EVENT_ID = uuid.uuid7()
POST_ID = uuid.uuid7()
AUTHOR_ID = uuid.uuid7()
AUTHOR_NAME = "Estel Observadora"


def _author(name: str | None = AUTHOR_NAME) -> PostAuthor:
    return PostAuthor(id=AUTHOR_ID, name=name)


def _comment(
    text: str = "Quina foto més nítida del cel!",
    *,
    post_id: uuid.UUID = POST_ID,
    author: PostAuthor | None = None,
    comment_id: uuid.UUID | None = None,
    now: datetime | None = None,
) -> PostComment:
    return PostComment.create(
        post_id=post_id,
        author=author or _author(),
        text=text,
        id=comment_id,
        now=now,
    )


# --- Constants i codis d'error (TG-859) ---


def test_tg859_comment_error_codes_and_max_length() -> None:
    assert COMMENT_MAX_LENGTH == 500
    assert COMMENT_TEXT_EMPTY == "COMMENT_TEXT_EMPTY"
    assert COMMENT_TEXT_TOO_LONG == "COMMENT_TEXT_TOO_LONG"
    assert COMMENT_NOT_FOUND == "COMMENT_NOT_FOUND"
    assert COMMENT_FORBIDDEN == "COMMENT_FORBIDDEN"


# --- Post al feed general, etiqueta d'esdeveniment i comptadors (TG-859) ---


def test_tg859_post_create_without_event_id_sets_feed_defaults() -> None:
    """TG-859: a general-feed post has no event_id/event and zeroed counters."""
    post = Post.create(
        author=_author(),
        text="Cel net avui des del Montsec",
        now=NOW,
    )

    assert post.event_id is None
    assert post.event is None
    assert post.likes_count == 0
    assert post.liked_by_me is False
    assert post.comments_count == 0


def test_tg859_post_accepts_consistent_event_tag() -> None:
    """TG-859: Post accepts an event tag whose id matches event_id."""
    tag = PostEventTag(id=EVENT_ID, title="Perseides 2026")
    post = Post(
        id=POST_ID,
        event_id=EVENT_ID,
        event=tag,
        author=_author(),
        text="Molts meteors aquesta nit",
        created_at=NOW,
        updated_at=NOW,
        likes_count=4,
        liked_by_me=True,
        comments_count=2,
    )

    assert post.event_id == EVENT_ID
    assert post.event == tag
    assert post.likes_count == 4
    assert post.liked_by_me is True
    assert post.comments_count == 2


def test_tg859_post_event_tag_is_frozen() -> None:
    """TG-859: PostEventTag is an immutable value object."""
    tag = PostEventTag(id=EVENT_ID, title="Eclipsi solar")

    with pytest.raises(PydanticValidationError):
        tag.title = "Un altre títol"  # type: ignore[misc]


def test_tg859_post_rejects_event_tag_with_mismatched_event_id() -> None:
    """TG-859: invariant fails when event.id differs from event_id."""
    other_event_id = uuid.uuid7()
    tag = PostEventTag(id=other_event_id, title="Geminides")

    with pytest.raises(ValueError):
        Post(
            id=POST_ID,
            event_id=EVENT_ID,
            event=tag,
            author=_author(),
            text="Observació de prova",
            created_at=NOW,
            updated_at=NOW,
        )


def test_tg859_post_rejects_event_tag_when_event_id_is_none() -> None:
    """TG-859: invariant fails when event is provided but event_id is None."""
    tag = PostEventTag(id=EVENT_ID, title="Geminides")

    with pytest.raises(ValueError):
        Post(
            id=POST_ID,
            event_id=None,
            event=tag,
            author=_author(),
            text="Observació de prova",
            created_at=NOW,
            updated_at=NOW,
        )


def test_tg859_post_rejects_negative_likes_count() -> None:
    """TG-859: Post refuses negative likes_count."""
    with pytest.raises(PydanticValidationError):
        Post(
            id=POST_ID,
            event_id=None,
            author=_author(),
            text="Observació",
            created_at=NOW,
            updated_at=NOW,
            likes_count=-1,
        )


def test_tg859_post_rejects_negative_comments_count() -> None:
    """TG-859: Post refuses negative comments_count."""
    with pytest.raises(PydanticValidationError):
        Post(
            id=POST_ID,
            event_id=None,
            author=_author(),
            text="Observació",
            created_at=NOW,
            updated_at=NOW,
            comments_count=-1,
        )


# --- PostLikeResult (TG-859) ---


def test_tg859_post_like_result_is_frozen_and_rejects_negative_count() -> None:
    """TG-859: PostLikeResult holds non-negative likes_count and is immutable."""
    result = PostLikeResult(likes_count=0, liked_by_me=False)
    assert result.likes_count == 0
    assert result.liked_by_me is False

    liked = PostLikeResult(likes_count=3, liked_by_me=True)
    assert liked.likes_count == 3
    assert liked.liked_by_me is True

    with pytest.raises(PydanticValidationError):
        liked.likes_count = 4  # type: ignore[misc]

    with pytest.raises(PydanticValidationError):
        PostLikeResult(likes_count=-1, liked_by_me=False)


# --- PostComment (TG-859) ---


def test_tg859_comment_create_sets_fields_uuid7_and_utc_timestamp() -> None:
    """TG-859: PostComment.create generates UUIDv7 and UTC created_at."""
    before = datetime.now(UTC)
    c1 = _comment(text="Molt bona captura!")
    c2 = _comment(text="Segon comentari")
    after = datetime.now(UTC)

    assert c1.post_id == POST_ID
    assert c1.author.id == AUTHOR_ID
    assert c1.author.name == AUTHOR_NAME
    assert c1.text == "Molt bona captura!"
    assert c1.id.version == 7
    assert c2.id.version == 7
    assert c1.id != c2.id
    assert c1.created_at.utcoffset() == UTC.utcoffset(None)
    assert before <= c1.created_at <= after


def test_tg859_comment_create_accepts_explicit_id_and_now() -> None:
    """TG-859: PostComment.create respects explicit id and now."""
    explicit_id = uuid.uuid7()
    comment = _comment(text="Excel·lent!", comment_id=explicit_id, now=NOW)

    assert comment.id == explicit_id
    assert comment.created_at == NOW


def test_tg859_comment_text_accepts_boundary_lengths() -> None:
    """TG-859: comment text accepts 1 and exactly COMMENT_MAX_LENGTH (500) chars."""
    min_comment = _comment(text="x")
    assert len(min_comment.text) == 1

    max_comment = _comment(text="a" * COMMENT_MAX_LENGTH)
    assert len(max_comment.text) == COMMENT_MAX_LENGTH


def test_tg859_comment_text_strips_whitespace_and_keeps_html_as_plain_text() -> None:
    """TG-859 / ADR-0024: trims surrounding spaces, drops NUL/control, keeps HTML."""
    raw = "   <b>Hola</b> <script>alert(1)</script>\x00  \n"
    comment = _comment(text=raw)

    assert comment.text == "<b>Hola</b> <script>alert(1)</script>"


def test_tg859_comment_text_preserves_internal_newlines_and_tabs() -> None:
    """TG-859: internal newlines and tabs are preserved after cleaning."""
    text = "Primera línia\nSegona\tlínia"
    comment = _comment(text=text)

    assert comment.text == text


@pytest.mark.parametrize(
    "invalid_text",
    [
        pytest.param("", id="empty"),
        pytest.param("   \n\t  ", id="whitespace-only"),
        pytest.param("\u200b\u200c\u200d\u2060\ufeff", id="invisible-only"),
    ],
)
def test_tg859_comment_text_rejects_empty_blank_or_invisible(invalid_text: str) -> None:
    """TG-859: empty, whitespace-only, or zero-width text raises COMMENT_TEXT_EMPTY."""
    with pytest.raises(ValidationError) as exc:
        _comment(text=invalid_text)

    assert exc.value.code == COMMENT_TEXT_EMPTY


def test_tg859_comment_text_rejects_text_exceeding_max_length() -> None:
    """TG-859: 501 characters raises COMMENT_TEXT_TOO_LONG."""
    too_long = "a" * (COMMENT_MAX_LENGTH + 1)

    with pytest.raises(ValidationError) as exc:
        _comment(text=too_long)

    assert exc.value.code == COMMENT_TEXT_TOO_LONG


def test_tg859_comment_is_frozen() -> None:
    """TG-859: PostComment is immutable."""
    comment = _comment(now=NOW)

    with pytest.raises(PydanticValidationError):
        comment.text = "Editat directament"  # type: ignore[misc]


# --- CommentCursor i CommentRepositoryPage (TG-859) ---


def test_tg859_comment_cursor_and_page_are_frozen() -> None:
    """TG-859: CommentCursor and CommentRepositoryPage hold data and are immutable."""
    comment = _comment(now=NOW)
    cursor = CommentCursor(created_at=comment.created_at, id=comment.id)
    page = CommentRepositoryPage(comments=[comment], next_cursor=cursor)
    last_page = CommentRepositoryPage(comments=[])

    assert page.comments == [comment]
    assert page.next_cursor == cursor
    assert last_page.comments == []
    assert last_page.next_cursor is None

    with pytest.raises(PydanticValidationError):
        cursor.id = uuid.uuid7()  # type: ignore[misc]

    with pytest.raises(PydanticValidationError):
        page.next_cursor = None  # type: ignore[misc]
