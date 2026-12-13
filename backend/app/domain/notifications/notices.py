"""Texts of the notices that are not event reminders (TG-876), in the language of
who receives them."""

import uuid

from app.domain.devices.models import PushNotification
from app.domain.shared.language import Language

# Title, body and the name of a follower without one.
_NEW_FOLLOWER = {
    Language.CA: ("Nou seguidor", "{name} ha començat a seguir-te.", "Algú"),
    Language.ES: ("Nuevo seguidor", "{name} ha empezado a seguirte.", "Alguien"),
    Language.EN: ("New follower", "{name} started following you.", "Someone"),
}


def build_new_follower(
    follower_id: uuid.UUID, follower_name: str | None, language: Language
) -> PushNotification:
    """The push of a new follower; tapping it opens the follower's profile."""
    title, body, someone = _NEW_FOLLOWER[language]
    name = (follower_name or "").strip() or someone
    return PushNotification(
        title=title,
        body=body.format(name=name),
        data={"type": "new_follower", "user_id": str(follower_id)},
    )
