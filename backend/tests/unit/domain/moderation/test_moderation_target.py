"""What the moderation worker evaluates of a queue item (TG-81, task 4/8)."""

import pytest
from pydantic import ValidationError

from app.domain.moderation.models import ModerationTarget


def test_tg81_a_target_without_image_has_only_text() -> None:
    # TG-81 criteri 14: els missatges no tenen imatge
    target = ModerationTarget(text="hola")

    assert target.text == "hola"
    assert target.image_path is None


def test_tg81_a_target_keeps_the_image_path_of_a_post() -> None:
    # TG-81 criteri 14: la ruta relativa de la imatge d'un post (TG-96)
    target = ModerationTarget(text="via lactia", image_path="posts/abc.webp")

    assert (target.text, target.image_path) == ("via lactia", "posts/abc.webp")


def test_tg81_a_target_is_immutable() -> None:
    # TG-81 criteri 14
    target = ModerationTarget(text="hola", image_path="posts/abc.webp")

    with pytest.raises(ValidationError):
        target.image_path = None  # type: ignore[misc, unused-ignore]

    assert target.image_path == "posts/abc.webp"
