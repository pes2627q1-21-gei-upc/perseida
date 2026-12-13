import uuid

from app.domain.notifications.notices import build_photo_vote
from app.infrastructure.notifications.social_push import SocialPush


class FcmPhotoVoteNotifier(SocialPush):
    """PhotoVoteNotifier that sends a push (TG-877)."""

    async def new_vote(
        self, voter_id: uuid.UUID, author_id: uuid.UUID, event_id: uuid.UUID
    ) -> None:
        await self._send(
            author_id,
            voter_id,
            lambda preference: preference.photo_votes,
            lambda name, language: build_photo_vote(event_id, name, language),
        )
