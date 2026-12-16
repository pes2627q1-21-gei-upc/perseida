"""Mapping between post rows and domain entities, shared by the posts
repository and the moderation worker (TG-81, TG-859)."""

from app.domain.posts.models import (
    Post,
    PostAuthor,
    PostComment,
    PostEventTag,
    PostRevision,
)
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.posts.tables import PostCommentRow, PostRow


def to_domain(
    row: PostRow,
    author_name: str | None,
    *,
    event_title: str | None = None,
    likes_count: int = 0,
    liked_by_me: bool = False,
    comments_count: int = 0,
) -> Post:
    revision = None
    if row.pending_revision_text is not None and row.pending_revision_status:
        revision = PostRevision(
            text=row.pending_revision_text,
            status=ModerationStatus(row.pending_revision_status),
        )
    event = (
        PostEventTag(id=row.event_id, title=event_title)
        if row.event_id is not None and event_title is not None
        else None
    )
    return Post(
        id=row.id,
        event_id=row.event_id,
        event=event,
        author=PostAuthor(id=row.user_id, name=author_name),
        text=row.text,
        created_at=row.created_at,
        edited_at=row.edited_at,
        # NOT NULL in the table; a row built without it gets the value the
        # migration gave the stored posts, COALESCE(edited_at, created_at).
        updated_at=row.updated_at or row.edited_at or row.created_at,
        client_id=row.client_id,
        image_path=row.image_path,
        likes_count=likes_count,
        liked_by_me=liked_by_me,
        comments_count=comments_count,
        moderation_status=ModerationStatus(row.moderation_status),
        version=row.version,
        pending_revision=revision,
    )


def comment_to_domain(row: PostCommentRow, author_name: str | None) -> PostComment:
    return PostComment(
        id=row.id,
        post_id=row.post_id,
        author=PostAuthor(id=row.user_id, name=author_name),
        text=row.text,
        created_at=row.created_at,
    )


def revision_text(post: Post) -> str | None:
    return post.pending_revision.text if post.pending_revision else None


def revision_status(post: Post) -> str | None:
    return post.pending_revision.status.value if post.pending_revision else None
