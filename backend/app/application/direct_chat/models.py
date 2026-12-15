"""Read models returned by the direct chat use cases."""

import uuid

from pydantic import AwareDatetime, BaseModel, ConfigDict

from app.domain.direct_chat.models import DirectMessage, DirectMessageKind
from app.domain.shared.moderation import ModerationStatus


class ConversationOverview(BaseModel):
    """One row of the conversation list of a user."""

    model_config = ConfigDict(frozen=True)

    conversation_id: uuid.UUID
    other_user_id: uuid.UUID
    other_display_name: str | None = None
    other_avatar_url: str | None = None
    # Empty when the last message is hidden by moderation (TG-740): the app writes
    # the notice in the language of the user.
    last_message_preview: str | None
    last_message_hidden: bool = False
    # TG-949: the last message has a photo (the app writes «Foto» as its preview
    # when the text is empty).
    last_message_has_image: bool = False
    last_message_at: AwareDatetime | None
    last_message_sender_id: uuid.UUID | None
    # TG-81: null without messages; the others only ever read `approved`.
    last_message_moderation_status: ModerationStatus | None
    # TG-97: null without messages. A minigame message is written in the language
    # of whoever receives it, so the app writes its preview from the kind.
    last_message_kind: DirectMessageKind | None
    unread_count: int
    blocked_by_me: bool
    created_at: AwareDatetime


class DirectHistoryPage(BaseModel):
    """A page of history, newest first; ``next_cursor`` is None at the end."""

    model_config = ConfigDict(frozen=True)

    items: list[DirectMessage]
    next_cursor: str | None = None
