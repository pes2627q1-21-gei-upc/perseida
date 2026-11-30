import uuid

from app.domain.direct_chat.models import DirectMessage


class NoopPushNotifier:
    """PushNotifier that sends nothing: a test double (production uses FCM)."""

    async def notify(self, recipient_id: uuid.UUID, message: DirectMessage) -> None:
        return None
