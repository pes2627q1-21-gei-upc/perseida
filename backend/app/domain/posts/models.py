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
    POST_MAX_LENGTH,
    POST_TEXT_EMPTY,
    POST_TEXT_TOO_LONG,
)
from app.domain.shared.errors import ValidationError
from app.domain.shared.moderation import ModerationStatus, Verdict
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


class PostRevision(BaseModel):
    """An edit of an approved post that is not published yet.

    Its text is not validated again: ``Post.submit_edit`` builds it already clean.
    """

    model_config = ConfigDict(frozen=True)

    text: str
    status: Literal[ModerationStatus.PENDING, ModerationStatus.IN_REVIEW]


class Post(BaseModel):
    """A publication created by a user under an astronomical event.

    ``image_path`` is where its optional image is stored, relative to the media
    root (TG-96); editing a post never changes it. ``updated_at`` is the time of the
    last write (the creation or the last edit), the one last-write-wins compares
    (TG-66). ``client_id`` is the optional idempotency key the client sent on
    creating it: a resend with the same key returns this post instead of a new one.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    event_id: uuid.UUID
    author: PostAuthor
    text: str
    created_at: AwareDatetime
    edited_at: AwareDatetime | None = None
    updated_at: AwareDatetime
    client_id: uuid.UUID | None = None
    image_path: str | None = None
    # Repositories neither save nor read these three yet (TG-81, tasks 2/8 and 3/8).
    # Excluded from dumps so they reach neither responses nor inserts.
    moderation_status: ModerationStatus = Field(
        default=ModerationStatus.PENDING, exclude=True
    )
    version: int = Field(default=1, ge=1, exclude=True)
    pending_revision: PostRevision | None = Field(default=None, exclude=True)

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
        event_id: uuid.UUID,
        author: PostAuthor,
        text: str,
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
            author=author,
            text=text,
            created_at=created_at,
            updated_at=created_at,
            client_id=client_id,
            image_path=image_path,
        )

    def edit(self, new_text: str, *, at: AwareDatetime | None = None) -> Self:
        """Return a copy with ``new_text``, edited and last updated ``at`` (now if
        not given).

        It keeps the moderation status, version and pending revision (TG-81): the
        repository saves them explicitly. Replaced by ``submit_edit`` in task 3/8.
        """
        written_at = at or datetime.now(UTC)
        return self.__class__(
            id=self.id,
            event_id=self.event_id,
            author=self.author,
            text=new_text,
            created_at=self.created_at,
            edited_at=written_at,
            updated_at=written_at,
            client_id=self.client_id,
            image_path=self.image_path,
            moderation_status=self.moderation_status,
            version=self.version,
            pending_revision=self.pending_revision,
        )

    def submit_edit(self, new_text: str) -> Self:
        """Return a copy with the author's new text, waiting for moderation.

        A never approved post replaces its text. An approved one keeps showing it and
        holds the new text as a pending revision, dropped if the author goes back to
        the approved text. Each change is a new version; resubmitting the latest text
        changes nothing. ``edited_at`` only moves when a new text gets published.
        """
        # model_copy does not validate, so the text validator is called here.
        text = self._validate_text(new_text)
        revision = self.pending_revision
        if text == (revision.text if revision else self.text):
            return self

        changes: dict[str, object] = {"version": self.version + 1}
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
