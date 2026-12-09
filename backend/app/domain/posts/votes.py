"""Vote for the best photo of an event (TG-67).

Each person has one vote per event: voting another photo moves it there, and it can
be withdrawn. The best photo is the one with the most votes; on a tie, the oldest.
"""

import uuid
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Self

from pydantic import AwareDatetime, BaseModel, ConfigDict

from app.domain.posts.errors import (
    PHOTO_VOTE_NO_IMAGE,
    PHOTO_VOTE_OWN_POST,
    PHOTO_VOTE_WRONG_EVENT,
)
from app.domain.posts.models import Post
from app.domain.shared.errors import BusinessRuleViolation


class PhotoVote(BaseModel):
    """The vote of ``user_id`` in ``event_id``, for the photo of ``post_id``."""

    model_config = ConfigDict(frozen=True)

    event_id: uuid.UUID
    user_id: uuid.UUID
    post_id: uuid.UUID
    voted_at: AwareDatetime

    @classmethod
    def cast(
        cls,
        *,
        event_id: uuid.UUID,
        voter_id: uuid.UUID,
        post: Post,
        now: AwareDatetime | None = None,
    ) -> Self:
        """The vote of ``voter_id`` for ``post`` in ``event_id``.

        Raises:
            BusinessRuleViolation: ``PHOTO_VOTE_WRONG_EVENT`` if the post is of
                another event, ``PHOTO_VOTE_NO_IMAGE`` if it has no photo and
                ``PHOTO_VOTE_OWN_POST`` if it is of the voter.
        """
        if post.event_id != event_id:
            raise BusinessRuleViolation(
                PHOTO_VOTE_WRONG_EVENT, "The post is of another event"
            )
        if post.image_path is None:
            raise BusinessRuleViolation(PHOTO_VOTE_NO_IMAGE, "The post has no photo")
        if post.author.id == voter_id:
            raise BusinessRuleViolation(
                PHOTO_VOTE_OWN_POST, "Nobody can vote their own photo"
            )
        return cls(
            event_id=event_id,
            user_id=voter_id,
            post_id=post.id,
            voted_at=now or datetime.now(UTC),
        )


class PhotoTally(BaseModel):
    """The votes of a photo of an event, and whether one of them is the viewer's."""

    model_config = ConfigDict(frozen=True)

    post_id: uuid.UUID
    created_at: AwareDatetime
    votes: int
    voted_by_me: bool = False


def best_photo(tallies: Iterable[PhotoTally]) -> PhotoTally | None:
    """The photo with the most votes; on a tie, the oldest (and then the lowest id,
    so the answer never depends on the order). None if no photo has votes."""
    voted = [tally for tally in tallies if tally.votes > 0]
    if not voted:
        return None
    return min(voted, key=lambda tally: (-tally.votes, tally.created_at, tally.post_id))
