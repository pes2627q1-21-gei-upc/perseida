"""Stories in the moderation queue: a content with an image and no text
(TG-68, task TG-839)."""

import pytest
from pydantic import ValidationError

from app.domain.moderation.models import ContentKind, ModerationTarget


def test_tg839_the_queue_has_a_kind_for_the_stories() -> None:
    # TG-68 criteri 3: la foto entra a la cua de #81 amb un tipus propi
    assert ContentKind.STORY.value == "story"
    assert ContentKind("story") is ContentKind.STORY


def test_tg839_a_story_is_moderated_by_its_image_only() -> None:
    # Sense text ni peu de foto: només hi ha la imatge per avaluar
    target = ModerationTarget(image_path="stories/foto.webp")

    assert target.text is None
    assert target.image_path == "stories/foto.webp"


def test_tg839_a_target_needs_a_text_or_an_image() -> None:
    # Res per avaluar no pot arribar al worker (mai s'aprovaria sense mirar-ho)
    with pytest.raises(ValidationError):
        ModerationTarget()

    with pytest.raises(ValidationError):
        ModerationTarget(text=None, image_path=None)
