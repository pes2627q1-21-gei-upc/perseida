import uuid
from datetime import UTC, datetime
from typing import Literal, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.domain.posts.errors import (
    COMMENT_MAX_LENGTH,
    COMMENT_TEXT_EMPTY,
    COMMENT_TEXT_TOO_LONG,
    POST_MAX_LENGTH,
    POST_REJECTED,
    POST_TEXT_EMPTY,
    POST_TEXT_TOO_LONG,
)
from app.domain.shared.errors import ConflictError, ValidationError
from app.domain.shared.moderation import (
    MODERATION_REVIEW_CONFLICT,
    ModerationStatus,
    ReviewDecision,
    Verdict,
)
from app.domain.shared.text import clean_user_text, has_visible_text


class PostAuthor(BaseModel):
    """The author of a community post.

    ``name`` is the profile name, or ``None`` when the account has none: the email
    is personal data and is never shown to the community (the app shows a generic
    name).
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    name: str | None


class PostEventTag(BaseModel):
    """Lightweight tag of the astronomical event linked to a post (TG-859)."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    title: str


class PostRevision(BaseModel):
    """An edit of an approved post that is not published yet.

    Its text is not validated again: ``Post.submit_edit`` builds it already clean.
    """

    model_config = ConfigDict(frozen=True)

    text: str
    status: Literal[
        ModerationStatus.PENDING, ModerationStatus.IN_REVIEW, ModerationStatus.REJECTED
    ]


class Post(BaseModel):
    """A community publication, either in the general feed or linked to an event.

    ``event_id`` and ``event`` are optional: ``None`` for a general-feed post, or
    populated when the post is linked to an astronomical event (TG-859).
    ``image_path`` is where its optional image is stored, relative to the media
    root (TG-96); editing a post never changes it. ``updated_at`` is the time of the
    last write (the creation or the last edit), the one last-write-wins compares
    (TG-66). ``client_id`` is the optional idempotency key the client sent on
    creating it: a resend with the same key returns this post instead of a new one.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    event_id: uuid.UUID | None = None
    event: PostEventTag | None = None
    author: PostAuthor
    text: str
    created_at: AwareDatetime
    edited_at: AwareDatetime | None = None
    updated_at: AwareDatetime
    client_id: uuid.UUID | None = None
    image_path: str | None = None
    likes_count: int = Field(default=0, ge=0)
    liked_by_me: bool = False
    comments_count: int = Field(default=0, ge=0)
    # Excluded from dumps so they reach neither responses nor inserts: the
    # repository saves and reads them explicitly (TG-81).
    moderation_status: ModerationStatus = Field(
        default=ModerationStatus.PENDING, exclude=True
    )
    version: int = Field(default=1, ge=1, exclude=True)
    pending_revision: PostRevision | None = Field(default=None, exclude=True)

    @model_validator(mode="after")
    def _event_tag_matches_event_id(self) -> Self:
        if self.event is not None and self.event.id != self.event_id:
            raise ValueError("event tag id must match event_id")
        return self

    @model_validator(mode="after")
    def _only_approved_has_revision(self) -> Self:
        approved = self.moderation_status is ModerationStatus.APPROVED
        if self.pending_revision is not None and not approved:
            raise ValueError("only an approved post can have a pending revision")
        return self

    @field_validator("text")
    @classmethod
    def _validate_text(cls, value: str) -> str:
        cleaned = clean_user_text(value)
        if not has_visible_text(cleaned):
            raise ValidationError(POST_TEXT_EMPTY, "Post text must not be empty")
        if len(cleaned) > POST_MAX_LENGTH:
            raise ValidationError(
                POST_TEXT_TOO_LONG,
                f"Post text must have at most {POST_MAX_LENGTH} characters",
            )
        return cleaned

    @classmethod
    def create(
        cls,
        *,
        author: PostAuthor,
        text: str,
        event_id: uuid.UUID | None = None,
        event: PostEventTag | None = None,
        id: uuid.UUID | None = None,
        now: AwareDatetime | None = None,
        client_id: uuid.UUID | None = None,
        image_path: str | None = None,
    ) -> Self:
        """Create a new post instance with generated UUIDv7 and UTC timestamp.

        It was last updated when it was created.
        """
        created_at = now or datetime.now(UTC)
        return cls(
            id=id or uuid.uuid7(),
            event_id=event_id,
            event=event,
            author=author,
            text=text,
            created_at=created_at,
            updated_at=created_at,
            client_id=client_id,
            image_path=image_path,
        )

    @property
    def awaiting_verdict(self) -> bool:
        """Whether the post itself or its revision waits for a moderation verdict."""
        revision = self.pending_revision
        if revision is not None:
            return revision.status is ModerationStatus.PENDING
        return self.moderation_status is ModerationStatus.PENDING

    @property
    def awaiting_review(self) -> bool:
        """Whether the post itself or its revision waits for a moderator (TG-812)."""
        revision = self.pending_revision
        if revision is not None:
            return revision.status is ModerationStatus.IN_REVIEW
        return self.moderation_status is ModerationStatus.IN_REVIEW

    def submit_edit(self, new_text: str, *, at: AwareDatetime | None = None) -> Self:
        """Return a copy with the author's new text, waiting for moderation.

        A never approved post replaces its text. An approved one keeps showing it and
        holds the new text as a pending revision, dropped if the author goes back to
        the approved text. Each change is a new version; resubmitting the latest text
        changes nothing. ``edited_at`` only moves when a new text gets published;
        ``updated_at`` is the instant of the write, ``at`` (now if not given), for
        the last-write-wins of TG-66. A rejected post cannot be edited.
        """
        if self.moderation_status is ModerationStatus.REJECTED:
            raise ConflictError(POST_REJECTED, "A rejected post cannot be edited")
        # model_copy does not validate, so the text validator is called here.
        text = self._validate_text(new_text)
        revision = self.pending_revision
        if text == (revision.text if revision else self.text):
            return self

        changes: dict[str, object] = {
            "version": self.version + 1,
            "updated_at": at or datetime.now(UTC),
        }
        if self.moderation_status is not ModerationStatus.APPROVED:
            changes["text"] = text
            changes["moderation_status"] = ModerationStatus.PENDING
        elif text == self.text:
            changes["pending_revision"] = None
        else:
            changes["pending_revision"] = PostRevision(
                text=text, status=ModerationStatus.PENDING
            )
        return self.model_copy(update=changes)

    def apply_verdict(
        self, version: int, verdict: Verdict, *, now: AwareDatetime | None = None
    ) -> Self:
        """Return a copy with the verdict of ``version`` applied.

        It resolves the pending revision if there is one, otherwise the post itself.
        An allowed revision becomes the text, edited at ``now``; a flagged one waits
        for review. Verdicts of other versions or of already resolved content are
        ignored.
        """
        if version != self.version:
            return self

        revision = self.pending_revision
        if revision is None:
            status = self.moderation_status.after(verdict)
            return self.model_copy(update={"moderation_status": status})
        if revision.status is not ModerationStatus.PENDING:
            return self
        if revision.status.after(verdict) is ModerationStatus.APPROVED:
            return self.model_copy(
                update={
                    "text": revision.text,
                    "edited_at": now or datetime.now(UTC),
                    "pending_revision": None,
                }
            )
        flagged = PostRevision(text=revision.text, status=ModerationStatus.IN_REVIEW)
        return self.model_copy(update={"pending_revision": flagged})

    def resolve_review(
        self, version: int, decision: ReviewDecision, *, now: AwareDatetime
    ) -> Self:
        """Return a copy with a moderator's decision on ``version`` applied.

        It resolves the revision in review if there is one, otherwise the post
        itself. An approved revision becomes the text, edited at ``now``; a rejected
        one stays, rejected, until the author edits again.

        Raises:
            ConflictError: MODERATION_REVIEW_CONFLICT if ``version`` is not the
                current one or nothing is in review.
        """
        if version != self.version:
            raise ConflictError(
                MODERATION_REVIEW_CONFLICT, "The review is of another version"
            )
        revision = self.pending_revision
        if revision is None:
            status = self.moderation_status.reviewed(decision)
            return self.model_copy(update={"moderation_status": status})
        if revision.status.reviewed(decision) is ModerationStatus.APPROVED:
            return self.model_copy(
                update={
                    "text": revision.text,
                    "edited_at": now,
                    "pending_revision": None,
                }
            )
        rejected = PostRevision(text=revision.text, status=ModerationStatus.REJECTED)
        return self.model_copy(update={"pending_revision": rejected})


class PostCursor(BaseModel):
    """Exclusive position cursor for pagination, ordered by created_at desc, id desc."""

    model_config = ConfigDict(frozen=True)

    created_at: AwareDatetime
    id: uuid.UUID


class PostRepositoryPage(BaseModel):
    """A paginated page of event posts."""

    model_config = ConfigDict(frozen=True)

    posts: list[Post]
    next_cursor: PostCursor | None = None


class PostLikeResult(BaseModel):
    """Updated like state of a post after liking or unliking it (TG-859)."""

    model_config = ConfigDict(frozen=True)

    likes_count: int = Field(ge=0)
    liked_by_me: bool


class PostComment(BaseModel):
    """A plain-text comment written by a user on a community post (TG-859)."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    post_id: uuid.UUID
    author: PostAuthor
    text: str
    created_at: AwareDatetime

    @field_validator("text")
    @classmethod
    def _validate_text(cls, value: str) -> str:
        cleaned = clean_user_text(value)
        if not has_visible_text(cleaned):
            raise ValidationError(COMMENT_TEXT_EMPTY, "Comment text must not be empty")
        if len(cleaned) > COMMENT_MAX_LENGTH:
            raise ValidationError(
                COMMENT_TEXT_TOO_LONG,
                f"Comment text must have at most {COMMENT_MAX_LENGTH} characters",
            )
        return cleaned

    @classmethod
    def create(
        cls,
        *,
        post_id: uuid.UUID,
        author: PostAuthor,
        text: str,
        id: uuid.UUID | None = None,
        now: AwareDatetime | None = None,
    ) -> Self:
        """Create a new comment with generated UUIDv7 and UTC timestamp."""
        return cls(
            id=id or uuid.uuid7(),
            post_id=post_id,
            author=author,
            text=text,
            created_at=now or datetime.now(UTC),
        )


class CommentCursor(BaseModel):
    """Exclusive position cursor for comment pagination (TG-859)."""

    model_config = ConfigDict(frozen=True)

    created_at: AwareDatetime
    id: uuid.UUID


class CommentRepositoryPage(BaseModel):
    """A paginated page of comments on a post (TG-859)."""

    model_config = ConfigDict(frozen=True)

    comments: list[PostComment]
    next_cursor: CommentCursor | None = None
