"""The push of a vote to a photo (TG-877), in the language of the author."""

import uuid

import pytest

from app.domain.notifications.notices import build_photo_vote
from app.domain.shared.language import Language

EVENT = uuid.uuid7()


@pytest.mark.parametrize(
    ("language", "title", "body"),
    [
        (Language.CA, "Nou vot", "Anna ha votat la teva foto."),
        (Language.ES, "Nuevo voto", "Anna ha votado tu foto."),
        (Language.EN, "New vote", "Anna voted for your photo."),
    ],
)
def test_tg877_the_notice_names_the_voter(
    language: Language, title: str, body: str
) -> None:
    notice = build_photo_vote(EVENT, "Anna", language)

    assert (notice.title, notice.body) == (title, body)


@pytest.mark.parametrize("name", [None, "   "])
def test_tg877_a_voter_without_a_name_is_someone(name: str | None) -> None:
    notice = build_photo_vote(EVENT, name, Language.CA)

    assert notice.body == "Algú ha votat la teva foto."


def test_tg877_the_data_lets_the_app_open_the_event_of_the_photo() -> None:
    notice = build_photo_vote(EVENT, "Anna", Language.CA)

    assert notice.data == {"type": "photo_vote", "event_id": str(EVENT)}
