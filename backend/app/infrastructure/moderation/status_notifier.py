"""Tells the author the verdict of her content (TG-81, task 6/8)."""

import json

from app.domain.moderation.models import ModeratedRef
from app.domain.moderation.ports import ModeratedContent
from app.domain.realtime.models import Frame, FrameType, direct_user_channel
from app.domain.shared.moderation import ModerationStatus
from app.domain.shared.ports import PubSub


class PubSubModerationStatusNotifier:
    """``ModerationStatusNotifier`` over the internal channel of the author.

    It asks ``content`` who wrote the content and its effective status (that of the
    pending revision of a post, if it has one), so it does not know the tables of
    the modules (ADR-0016). It tells nothing when the content is gone or waits
    again for a verdict (the verdict was of an older version).
    """

    def __init__(self, content: ModeratedContent, pubsub: PubSub) -> None:
        self._content = content
        self._pubsub = pubsub

    async def resolved(self, ref: ModeratedRef) -> None:
        outcome = await self._content.outcome(ref)
        if outcome is None or outcome.status is ModerationStatus.PENDING:
            return
        frame = Frame(
            type=FrameType.MODERATION_STATUS,
            payload={
                "content_type": ref.kind.value,
                "content_id": str(ref.content_id),
                "moderation_status": outcome.status.value,
            },
        )
        envelope = {
            "from": None,
            "frame": frame.model_dump(mode="json", exclude_none=True),
        }
        await self._pubsub.publish(
            direct_user_channel(outcome.author_id), json.dumps(envelope)
        )
