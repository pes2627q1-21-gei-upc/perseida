import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence

from firebase_admin import App, exceptions, messaging

from app.application.shared.error_codes import PUSH_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import PushNotification, PushResult

logger = logging.getLogger(__name__)

# FCM accepts at most 500 messages per batch.
_CHUNK_SIZE = 500
_DEAD_TOKEN_ERRORS = (messaging.UnregisteredError, exceptions.InvalidArgumentError)

SendEach = Callable[..., Awaitable[messaging.BatchResponse]]


class FirebasePushSender:
    """PushSender over Firebase Cloud Messaging (``firebase-admin``).

    One message per token, in chunks of at most 500. Per token: a dead token
    (unregistered or invalid) is INVALID_TOKEN so it gets purged; any other error
    (quota, server, credentials) is TRANSIENT_ERROR and the token is kept.

    The push is best effort, so there are NO retries: a failure is reported and the
    next message tries again. Every call has a timeout (``asyncio.wait_for``). If a
    whole call fails, times out or the SDK breaks, it raises PUSH_UNAVAILABLE, and a
    chunk failing fails the whole send (the service cannot act on a half result).

    Security: the credentials live only in the Firebase ``App`` (built in
    ``_initialize_app``); this class never sees them. Logs carry the error class and
    counts, never the SDK message (it may quote the token) nor a whole token.
    """

    def __init__(
        self,
        app: App,
        *,
        timeout_seconds: float = 10.0,
        send_each: SendEach = messaging.send_each_async,
    ) -> None:
        self._app = app
        self._timeout = timeout_seconds
        self._send_each = send_each

    async def send(
        self, tokens: Sequence[str], notification: PushNotification
    ) -> dict[str, PushResult]:
        results: dict[str, PushResult] = {}
        for start in range(0, len(tokens), _CHUNK_SIZE):
            chunk = list(tokens[start : start + _CHUNK_SIZE])
            results.update(await self._send_chunk(chunk, notification))
        return results

    async def _send_chunk(
        self, tokens: list[str], notification: PushNotification
    ) -> dict[str, PushResult]:
        messages = [self._message(token, notification) for token in tokens]
        try:
            batch = await asyncio.wait_for(
                self._send_each(messages, app=self._app), timeout=self._timeout
            )
        except Exception as exc:
            logger.warning(
                "FCM call failed for %d tokens: %s", len(tokens), type(exc).__name__
            )
            raise ExternalServiceError(PUSH_UNAVAILABLE) from exc
        if len(batch.responses) != len(tokens):
            logger.warning("FCM answered %d responses", len(batch.responses))
            raise ExternalServiceError(PUSH_UNAVAILABLE)
        return {
            token: self._classify(response)
            for token, response in zip(tokens, batch.responses, strict=True)
        }

    @staticmethod
    def _message(token: str, notification: PushNotification) -> messaging.Message:
        android = (
            messaging.AndroidConfig(
                notification=messaging.AndroidNotification(
                    channel_id=notification.android_channel_id
                )
            )
            if notification.android_channel_id
            else None
        )
        return messaging.Message(
            token=token,
            notification=messaging.Notification(
                title=notification.title, body=notification.body
            ),
            data=dict(notification.data) or None,
            android=android,
        )

    @staticmethod
    def _classify(response: messaging.SendResponse) -> PushResult:
        if response.success:
            return PushResult.SENT
        if isinstance(response.exception, _DEAD_TOKEN_ERRORS):
            return PushResult.INVALID_TOKEN
        # Quota, server errors, sender mismatch, bad credentials: keep the token.
        return PushResult.TRANSIENT_ERROR
