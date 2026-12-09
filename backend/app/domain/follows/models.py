import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator

from app.domain.follows.errors import (
    CANNOT_FOLLOW_SELF,
    USER_NOT_FOLLOWABLE,
    USER_NOT_FOUND,
)
from app.domain.shared.errors import BusinessRuleViolation, NotFoundError
from app.domain.users.models import AccountStatus, User


class Follow(BaseModel):
    """``follower_id`` follows ``followed_id``: one directed row per ordered pair."""

    model_config = ConfigDict(frozen=True)

    id: uuid.UUID
    follower_id: uuid.UUID
    followed_id: uuid.UUID
    created_at: AwareDatetime

    @model_validator(mode="after")
    def _check_not_self(self) -> Self:
        if self.follower_id == self.followed_id:
            raise BusinessRuleViolation(
                CANNOT_FOLLOW_SELF, "A user cannot follow themselves"
            )
        return self

    @classmethod
    def create(cls, follower_id: uuid.UUID, followed_id: uuid.UUID) -> Follow:
        """Start following ``followed_id``.

        Raises:
            BusinessRuleViolation: CANNOT_FOLLOW_SELF if both are the same user.
        """
        return cls(
            id=uuid.uuid7(),
            follower_id=follower_id,
            followed_id=followed_id,
            created_at=datetime.now(UTC),
        )


class FollowOutcome(StrEnum):
    """What ``FollowRepository.follow`` did."""

    CREATED = "created"
    EXISTING = "existing"
    BLOCKED = "blocked"


def ensure_followable(user: User) -> None:
    """Check that ``user`` can be followed.

    Raises:
        NotFoundError: USER_NOT_FOUND if the account was deleted (wins over status).
        BusinessRuleViolation: USER_NOT_FOLLOWABLE if suspended or banned.
    """
    if user.is_deleted:
        raise NotFoundError(USER_NOT_FOUND, "The user does not exist")
    if user.status is not AccountStatus.ACTIVE:
        raise BusinessRuleViolation(USER_NOT_FOLLOWABLE, "The user cannot be followed")


@dataclass(frozen=True, slots=True)
class FollowCounts:
    """Followers and followed users of an account (only active ones count)."""

    followers: int
    following: int


@dataclass(frozen=True, slots=True)
class FollowCursor:
    """Keyset position: the ``(created_at, id)`` of the last follow of a page."""

    at: datetime
    id: uuid.UUID


@dataclass(frozen=True, slots=True)
class FollowListItem:
    """A user in a followers/following list, as the viewer sees them."""

    user_id: uuid.UUID
    display_name: str | None
    avatar_url: str | None
    followed_at: datetime
    is_following: bool


@dataclass(frozen=True, slots=True)
class FollowPage:
    """A page of a list and the cursor of the next one (None on the last)."""

    items: list[FollowListItem]
    next_cursor: FollowCursor | None = None
