"""The push of a new follower (TG-876), in the language of who receives it."""

import uuid

import pytest

from app.domain.notifications.notices import build_new_follower
from app.domain.shared.language import Language

FOLLOWER = uuid.uuid7()


@pytest.mark.parametrize(
    ("language", "title", "body"),
    [
        (Language.CA, "Nou seguidor", "Anna ha començat a seguir-te."),
        (Language.ES, "Nuevo seguidor", "Anna ha empezado a seguirte."),
        (Language.EN, "New follower", "Anna started following you."),
    ],
)
def test_tg876_the_notice_names_the_follower(
    language: Language, title: str, body: str
) -> None:
    notice = build_new_follower(FOLLOWER, "Anna", language)

    assert (notice.title, notice.body) == (title, body)


@pytest.mark.parametrize("name", [None, "", "   "])
@pytest.mark.parametrize(
    ("language", "body"),
    [
        (Language.CA, "Algú ha començat a seguir-te."),
        (Language.ES, "Alguien ha empezado a seguirte."),
        (Language.EN, "Someone started following you."),
    ],
)
def test_tg876_a_follower_without_a_name_is_someone(
    name: str | None, language: Language, body: str
) -> None:
    assert build_new_follower(FOLLOWER, name, language).body == body


def test_tg876_the_name_is_trimmed() -> None:
    notice = build_new_follower(FOLLOWER, "  Anna  ", Language.CA)

    assert notice.body == "Anna ha començat a seguir-te."


def test_tg876_the_data_lets_the_app_open_the_profile_of_the_follower() -> None:
    notice = build_new_follower(FOLLOWER, "Anna", Language.CA)

    assert notice.data == {"type": "new_follower", "user_id": str(FOLLOWER)}
