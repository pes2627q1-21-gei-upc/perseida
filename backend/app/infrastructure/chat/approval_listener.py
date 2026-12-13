"""Fans out the chat messages the moderation worker approves (TG-81)."""

from app.application.chat.chat_service import ApprovedMessagePublisher
from app.domain.moderation.models import ContentKind, ModeratedRef


class ChatApprovalListener:
    """``ApprovedContentListener`` of the chats of events and outings."""

    def __init__(self, publisher: ApprovedMessagePublisher) -> None:
        self._publisher = publisher

    async def approved(self, ref: ModeratedRef) -> None:
        if ref.kind is ContentKind.CHAT_MESSAGE:
            await self._publisher.publish(ref.content_id)
