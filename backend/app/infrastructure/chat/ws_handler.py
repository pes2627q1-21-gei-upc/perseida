"""Chat rooms of the WebSocket (``chat:event:<id>``, ``chat:outing:<id>``), TG-459.

Adapts ``ChatService`` to the ``RoomHandler`` port of ``RealtimeSession``: the
room names the event or outing, the user is resolved from the ``sub`` of the
session and the service owns the rules (subscription to the event or
participation in the outing, rate limit, moderation, storage and fan-out).
Its errors travel unchanged to the session, which turns them into frames
``error``.
"""

import uuid
from collections.abc import Callable
from typing import Any, Literal

from app.application.chat.chat_service import ChatService
from app.application.realtime.errors import VALIDATION_ERROR
from app.application.realtime.room_handler import RoomRequest
from app.application.shared.message_content import message_content_of
from app.application.users.user_service import UserService
from app.domain.chat.models import RoomTarget
from app.domain.shared.errors import ValidationError
from app.domain.users.models import User

CHAT_ROOM_PREFIX = "chat:event:"
CHAT_OUTING_ROOM_PREFIX = "chat:outing:"


def _id_of(room: str, prefix: str) -> uuid.UUID:
    """The id of a chat room; only the canonical form of a UUID is accepted.

    Another spelling (no hyphens, upper case) would name a room nobody publishes
    to, so its subscriber would wait for messages that never come.
    """
    suffix = room.removeprefix(prefix)
    try:
        ref_id = uuid.UUID(suffix)
    except ValueError:
        raise ValidationError(VALIDATION_ERROR, "Invalid id in the room.") from None
    if str(ref_id) != suffix:
        raise ValidationError(VALIDATION_ERROR, "Invalid id in the room.")
    return ref_id


def _client_message_id_of(payload: dict[str, Any]) -> uuid.UUID:
    """The idempotency key of a message; only the canonical form of a UUID.

    Raises:
        ValidationError: VALIDATION_ERROR if it is missing or not canonical.
    """
    value = payload.get("client_message_id")
    error = ValidationError(
        VALIDATION_ERROR, "The message needs a canonical client_message_id."
    )
    if not isinstance(value, str):
        raise error
    try:
        key = uuid.UUID(value)
    except ValueError:
        raise error from None
    if str(key) != value:
        raise error
    return key


class ChatWsHandler:
    def __init__(
        self,
        service: Callable[[], ChatService],
        users: Callable[[], UserService],
        kind: Literal["event", "outing"] = "event",
    ) -> None:
        # Providers, not instances: the services are built over the resources of
        # the app when the first chat frame arrives, so a connection that never
        # uses the chat (or an app without database) does not need them.
        self._service = service
        self._users = users
        self._kind = kind
        self._prefix = CHAT_ROOM_PREFIX if kind == "event" else CHAT_OUTING_ROOM_PREFIX

    def _target_of(self, room: str) -> RoomTarget:
        ref_id = _id_of(room, self._prefix)
        if self._kind == "event":
            return RoomTarget.event(ref_id)
        return RoomTarget.outing(ref_id)

    async def _profile_of(self, request: RoomRequest) -> User:
        """The user of the session: ``sub`` is the Google subject, not the user id.

        Raises ``UnauthorizedError`` (INVALID_SESSION) or ``ForbiddenError``
        (ACCOUNT_SUSPENDED, ACCOUNT_DELETED), the same as the REST endpoints.
        """
        return await self._users().get_profile(request.sub)

    async def _user_of(self, request: RoomRequest) -> uuid.UUID:
        return (await self._profile_of(request)).id

    async def subscribe(self, request: RoomRequest) -> None:
        target = self._target_of(request.room)
        user_id = await self._user_of(request)
        await self._service().get_or_create_room(user_id, target)

    async def unsubscribe(self, request: RoomRequest) -> None:
        self._target_of(request.room)

    async def message(
        self, request: RoomRequest, payload: dict[str, Any]
    ) -> dict[str, Any]:
        target = self._target_of(request.room)
        text, image_path = message_content_of(payload)
        client_message_id = _client_message_id_of(payload)
        profile = await self._profile_of(request)
        message = await self._service().send_message(
            profile.id,
            target,
            text,
            client_message_id=client_message_id,
            author_name=profile.display_name,
            origin=request.conn_id,
            image_path=image_path,
        )
        stored = message.model_dump(mode="json")
        # TG-81: the status is excluded from the dump; on a retry it is the real one
        return {
            "id": stored["id"],
            "sent_at": stored["sent_at"],
            "moderation_status": message.moderation_status.value,
        }
