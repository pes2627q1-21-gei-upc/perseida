"""Verdict of the moderation queue on a 24-hour story (TG-68, task TG-839).

Criterion 3: ``allow`` approves the story and ``flagged`` sends it to human review.
Only a pending story is resolved, and a story that expired before its evaluation
ignores the verdict. The clock is always injected.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.domain.shared.moderation import ModerationStatus, Verdict
from app.domain.stories import STORY_LIFETIME, EventStory, StoryAuthor

NOW = datetime(2026, 12, 11, 21, 0, tzinfo=UTC)
TICK = timedelta(microseconds=1)


def _story(status: ModerationStatus = ModerationStatus.PENDING) -> EventStory:
    story = EventStory.create(
        event_id=uuid.uuid7(),
        author=StoryAuthor(id=uuid.uuid7(), name="Estel"),
        image_path="stories/foto.webp",
        now=NOW,
    )
    return story.model_copy(update={"status": status})


@pytest.mark.parametrize(
    ("verdict", "expected"),
    [
        (Verdict.ALLOW, ModerationStatus.APPROVED),
        (Verdict.FLAGGED, ModerationStatus.IN_REVIEW),
    ],
)
def test_tg839_a_pending_story_takes_the_status_of_the_verdict(
    verdict: Verdict, expected: ModerationStatus
) -> None:
    # TG-68 criteri 3: allow -> visible; flagged -> revisió humana, no visible
    story = _story()

    resolved = story.apply_verdict(verdict, now=NOW + timedelta(minutes=1))

    assert resolved.status is expected
    assert resolved.model_dump(exclude={"status"}) == story.model_dump(
        exclude={"status"}
    )


def test_tg839_applying_a_verdict_does_not_change_the_original_story() -> None:
    # Entitat immutable: el veredicte retorna una còpia
    story = _story()

    story.apply_verdict(Verdict.ALLOW, now=NOW)

    assert story.status is ModerationStatus.PENDING


@pytest.mark.parametrize(
    "status", [ModerationStatus.APPROVED, ModerationStatus.IN_REVIEW]
)
@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg839_a_resolved_story_ignores_a_new_verdict(
    status: ModerationStatus, verdict: Verdict
) -> None:
    # Reintent sense duplicats: un veredicte repetit no canvia una ja resolta
    story = _story(status)

    assert story.apply_verdict(verdict, now=NOW).status is status


@pytest.mark.parametrize("verdict", list(Verdict))
@pytest.mark.parametrize("after_expiry", [timedelta(0), TICK, timedelta(hours=3)])
def test_tg839_an_expired_story_ignores_the_verdict(
    verdict: Verdict, after_expiry: timedelta
) -> None:
    # TG-839: si caduca abans de l'avaluació, el veredicte s'ignora sense error
    story = _story()

    resolved = story.apply_verdict(verdict, now=NOW + STORY_LIFETIME + after_expiry)

    assert resolved.status is ModerationStatus.PENDING


@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg839_a_story_one_tick_before_expiry_is_still_resolved(
    verdict: Verdict,
) -> None:
    # Límit exacte: just abans de caducar encara s'aplica
    story = _story()

    resolved = story.apply_verdict(verdict, now=NOW + STORY_LIFETIME - TICK)

    assert resolved.status is ModerationStatus.PENDING.after(verdict)
