"""Texts of the notices that are not event reminders (TG-876), in the language of
who receives them."""

import uuid
from datetime import date

from app.domain.devices.models import PushNotification
from app.domain.shared.language import Language

# Title, body and the name of a follower without one.
_NEW_FOLLOWER = {
    Language.CA: ("Nou seguidor", "{name} ha començat a seguir-te.", "Algú"),
    Language.ES: ("Nuevo seguidor", "{name} ha empezado a seguirte.", "Alguien"),
    Language.EN: ("New follower", "{name} started following you.", "Someone"),
}

_PHOTO_VOTE = {
    Language.CA: ("Nou vot", "{name} ha votat la teva foto.", "Algú"),
    Language.ES: ("Nuevo voto", "{name} ha votado tu foto.", "Alguien"),
    Language.EN: ("New vote", "{name} voted for your photo.", "Someone"),
}

_DAILY_IMAGE = {
    Language.CA: ("Imatge del dia", "Ja tens la nova imatge astronòmica del dia."),
    Language.ES: (
        "Imagen del día",
        "Ya tienes la nueva imagen astronómica del día.",
    ),
    Language.EN: (
        "Picture of the day",
        "The new astronomy picture of the day is here.",
    ),
}


def _notice(
    texts: tuple[str, str, str], name: str | None, data: dict[str, str]
) -> PushNotification:
    title, body, someone = texts
    return PushNotification(
        title=title,
        body=body.format(name=(name or "").strip() or someone),
        data=data,
    )


def build_new_follower(
    follower_id: uuid.UUID, follower_name: str | None, language: Language
) -> PushNotification:
    """The push of a new follower; tapping it opens the follower's profile."""
    data = {"type": "new_follower", "user_id": str(follower_id)}
    return _notice(_NEW_FOLLOWER[language], follower_name, data)


def build_photo_vote(
    event_id: uuid.UUID, voter_name: str | None, language: Language
) -> PushNotification:
    """The push of a vote to a photo; tapping it opens the event of the photo."""
    data = {"type": "photo_vote", "event_id": str(event_id)}
    return _notice(_PHOTO_VOTE[language], voter_name, data)


def build_daily_image(day: date, language: Language) -> PushNotification:
    """The push of the picture of the day; tapping it opens that screen."""
    title, body = _DAILY_IMAGE[language]
    return PushNotification(
        title=title,
        body=body,
        data={"type": "daily_image", "date": day.isoformat()},
    )
