import uuid
from collections.abc import Collection

from pydantic import BaseModel, ConfigDict

from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import Post
from app.domain.posts.ports import EventLookup, PhotoVoteRepository, PostRepository
from app.domain.posts.votes import PhotoTally, PhotoVote
from app.domain.shared.errors import NotFoundError
from app.domain.shared.moderation import ModerationStatus


class BestPhoto(BaseModel):
    """The best photo of an event and its votes."""

    model_config = ConfigDict(frozen=True)

    post: Post
    tally: PhotoTally


class PhotoVoteService:
    """Use cases of the vote for the best photo of an event (TG-67)."""

    def __init__(
        self, posts: PostRepository, events: EventLookup, votes: PhotoVoteRepository
    ) -> None:
        self._posts = posts
        self._events = events
        self._votes = votes

    async def _require_event(self, event_id: uuid.UUID) -> None:
        if not await self._events.exists(event_id):
            raise NotFoundError("EVENT_NOT_FOUND", f"Event {event_id} does not exist")

    async def vote(
        self, event_id: uuid.UUID, voter_id: uuid.UUID, post_id: uuid.UUID
    ) -> uuid.UUID | None:
        """Vote the photo of ``post_id``; a vote the person had in the event moves.

        Returns the author of the photo, to tell them, or None when the vote was
        already for it.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND``, or ``POST_NOT_FOUND`` if the post does
                not exist, moderation hid it or has not approved it.
            BusinessRuleViolation: the post is of another event, has no photo or is
                of the voter.
        """
        await self._require_event(event_id)
        post = await self._posts.get_by_id(post_id)
        # Only what everybody can see can be voted: not a post moderation has not
        # approved (TG-81).
        if post is None or post.moderation_status is not ModerationStatus.APPROVED:
            raise NotFoundError(POST_NOT_FOUND, f"Post {post_id} does not exist")
        new = await self._votes.cast(
            PhotoVote.cast(event_id=event_id, voter_id=voter_id, post=post)
        )
        return post.author.id if new else None

    async def withdraw(self, event_id: uuid.UUID, voter_id: uuid.UUID) -> None:
        """Remove the vote of ``voter_id`` in the event, if there is one.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND``.
        """
        await self._require_event(event_id)
        await self._votes.withdraw(event_id, voter_id)

    async def tallies(
        self,
        event_id: uuid.UUID,
        viewer_id: uuid.UUID,
        post_ids: Collection[uuid.UUID],
    ) -> dict[uuid.UUID, PhotoTally]:
        """The votes of ``post_ids`` (a page, or one post), by post; a post that is
        not there has none. Only those posts are counted (review of PR #286)."""
        if not post_ids:
            return {}
        return {
            tally.post_id: tally
            for tally in await self._votes.tallies(event_id, viewer_id, post_ids)
        }

    async def best_photo(
        self, event_id: uuid.UUID, viewer_id: uuid.UUID
    ) -> BestPhoto | None:
        """The most voted photo of the event (the oldest on a tie), or None.

        Raises:
            NotFoundError: ``EVENT_NOT_FOUND``.
        """
        await self._require_event(event_id)
        # Chosen by the storage, without reading every tally (review of PR #286).
        best = await self._votes.best(event_id, viewer_id)
        if best is None:
            return None
        post = await self._posts.get_by_id(best.post_id)
        # Deleted, hidden or no longer approved between the two reads: none this time.
        if post is None or post.moderation_status is not ModerationStatus.APPROVED:
            return None
        return BestPhoto(post=post, tally=best)
