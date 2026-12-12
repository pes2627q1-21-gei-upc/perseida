"""The moderation worker with a content that has an image and no text: the 24-hour
stories (TG-68, task TG-839).

Criterion 3: the photo is evaluated with ``evaluate_image`` only; ``allow`` approves
it, ``flagged`` sends it to review, and when the service is not available nothing is
approved and the item is retried later without being duplicated.
"""

from datetime import UTC, datetime

import pytest

from app.application.moderation.errors import (
    MODERATION_REJECTED_INPUT,
    MODERATION_UNAVAILABLE,
)
from app.application.moderation.worker import ModerationWorker
from app.application.shared.errors import ExternalServiceError
from app.domain.moderation.models import (
    ContentKind,
    ModerationTarget,
    QueueItem,
    Verdict,
    retry_delay,
)
from app.domain.shared.errors import ValidationError
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeContentEvaluator,
    FakeModeratedContent,
    FakeModerationQueue,
    FakeModerationStatusNotifier,
)
from tests.fakes.posts import FakeImageStore

NOW = datetime(2026, 12, 11, 21, 0, tzinfo=UTC)
IMAGE_PATH = "stories/0193-sintetica.webp"
IMAGE = b"RIFF-bytes-sintetics"


class Setup:
    def __init__(self, evaluator: FakeContentEvaluator | None) -> None:
        self.log: list[str] = []
        self.queue = FakeModerationQueue(lambda: NOW, self.log)
        self.content = FakeModeratedContent(self.log)
        self.images = FakeImageStore()
        self.evaluator = evaluator
        self.notifier = FakeModerationStatusNotifier()
        self.listener = FakeApprovedContentListener(self.log)

    def worker(self) -> ModerationWorker:
        return ModerationWorker(
            self.queue,
            self.content,
            self.images,
            self.evaluator,
            listener=self.listener,
            notifier=self.notifier,
            now=lambda: NOW,
        )

    def story(self) -> QueueItem:
        self.images.files[IMAGE_PATH] = IMAGE
        item = self.queue.add(kind=ContentKind.STORY)
        self.content.wait(item, ModerationTarget(image_path=IMAGE_PATH))
        return item


@pytest.mark.parametrize("verdict", list(Verdict))
async def test_tg839_a_story_is_evaluated_by_its_image_and_never_by_text(
    verdict: Verdict,
) -> None:
    # TG-68 criteri 3: s'avalua amb evaluate_image; no hi ha text a moderar
    setup = Setup(FakeContentEvaluator(images={IMAGE: verdict}))
    item = setup.story()

    assert await setup.worker().process_next() is True

    assert setup.evaluator is not None
    assert setup.evaluator.evaluated_texts == []
    assert setup.evaluator.evaluated_images == [IMAGE]
    assert setup.content.applied == [(item.id, verdict)]
    assert item.id not in setup.queue.items


async def test_tg839_an_unavailable_service_never_approves_a_story() -> None:
    # TG-68 criteri 3: si el servei falla, mai s'aprova per defecte; es reintenta
    unavailable = ExternalServiceError(MODERATION_UNAVAILABLE)
    setup = Setup(FakeContentEvaluator(images={IMAGE: unavailable}))
    item = setup.story()

    await setup.worker().process_next()

    assert setup.content.applied == []
    assert setup.listener.items == []
    retried = setup.queue.items[item.id]
    assert retried.attempts == 1
    assert retried.next_attempt_at == NOW + retry_delay(0)
    assert len(setup.queue.items) == 1


async def test_tg839_a_story_whose_image_is_rejected_goes_to_review() -> None:
    # Entrada no acceptada pel servei: la revisa una persona, no s'aprova
    rejected = ValidationError(MODERATION_REJECTED_INPUT)
    setup = Setup(FakeContentEvaluator(images={IMAGE: rejected}))
    item = setup.story()

    await setup.worker().process_next()

    assert setup.content.applied == [(item.id, Verdict.FLAGGED)]


async def test_tg839_a_story_whose_file_is_gone_goes_to_review() -> None:
    # Sense fitxer no es pot mirar: mai s'aprova sense veure-la
    setup = Setup(FakeContentEvaluator())
    item = setup.story()
    del setup.images.files[IMAGE_PATH]

    await setup.worker().process_next()

    assert setup.content.applied == [(item.id, Verdict.FLAGGED)]


async def test_tg839_a_target_with_nothing_to_evaluate_is_never_approved() -> None:
    # Fail-closed: si mai arribés un objectiu buit (sense validar), no s'aprova
    setup = Setup(FakeContentEvaluator())
    item = setup.queue.add(kind=ContentKind.STORY)
    setup.content.wait(
        item, ModerationTarget.model_construct(text=None, image_path=None)
    )

    await setup.worker().process_next()

    assert setup.content.applied == [(item.id, Verdict.FLAGGED)]
    assert setup.evaluator is not None
    assert setup.evaluator.evaluated_images == []
