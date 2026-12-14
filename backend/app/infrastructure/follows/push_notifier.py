import uuid

from app.domain.notifications.notices import build_new_follower
from app.infrastructure.notifications.social_push import SocialPush


class FcmFollowerNotifier(SocialPush):
    """FollowerNotifier that sends a push (TG-876)."""

    async def new_follower(
        self, follower_id: uuid.UUID, followed_id: uuid.UUID
    ) -> None:
        await self._send(
            followed_id,
            follower_id,
            lambda preference: preference.new_followers,
            lambda name, language: build_new_follower(follower_id, name, language),
        )
