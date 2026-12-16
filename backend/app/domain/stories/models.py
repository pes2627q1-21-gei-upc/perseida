import uuid
from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict

from app.domain.shared.moderation import ModerationStatus, Verdict
from app.domain.stories.errors import STORY_LIFETIME


class StoryAuthor(BaseModel):
    """The author of a story.

    ``name`` is the profile name, or ``None`` when the account has none: the email
    is personal data and is never shown to the community.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    name: str | None


class EventStory(BaseModel):
    """An ephemeral image published under an event, visible for 24 hours (TG-68).

    ``image_path`` is relative to the media root. The constructor rehydrates a
    stored story; new ones are made with :meth:`create`.
    """

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    event_id: uuid.UUID
    author: StoryAuthor
    image_path: str
    created_at: AwareDatetime
    expires_at: AwareDatetime
    status: ModerationStatus

    @classmethod
    def create(
        cls,
        *,
        event_id: uuid.UUID,
        author: StoryAuthor,
        image_path: str,
        now: AwareDatetime,
        id: uuid.UUID | None = None,
    ) -> Self:
        """Create a pending story that expires ``STORY_LIFETIME`` after ``now``."""
        return cls(
            id=id or uuid.uuid7(),
            event_id=event_id,
            author=author,
            image_path=image_path,
            created_at=now,
            expires_at=now + STORY_LIFETIME,
            status=ModerationStatus.PENDING,
        )

    def is_expired(self, now: AwareDatetime) -> bool:
        """Return whether the story has reached its expiry instant."""
        return now >= self.expires_at

    def is_author(self, user_id: uuid.UUID) -> bool:
        """Return whether ``user_id`` published the story."""
        return self.author.id == user_id

    def apply_verdict(self, verdict: Verdict, *, now: AwareDatetime) -> Self:
        """The story once the moderation ``verdict`` arrives at ``now`` (TG-839).

        Only a pending story is resolved; one that expired before its evaluation
        ignores the verdict, since nobody will see it again.
        """
        if self.is_expired(now):
            return self
        return self.model_copy(update={"status": self.status.after(verdict)})

    def is_visible_to(self, viewer_id: uuid.UUID, now: AwareDatetime) -> bool:
        """Return whether ``viewer_id`` can see the story at ``now``.

        An expired story is visible to nobody; otherwise an approved one is visible
        to everyone and a not yet approved one only to its author.
        """
        if self.is_expired(now):
            return False
        return self.status is ModerationStatus.APPROVED or self.is_author(viewer_id)
