"""TG-949: a chat message that is only a photo has no text to evaluate and, until
the image moderation of the chats exists (follow-up, ADR-0053), nothing else: the
worker does not call the evaluator and does not send it to review."""

from datetime import UTC, datetime

import pytest

from app.application.moderation.worker import ModerationWorker
from app.domain.moderation.models import ContentKind, ModerationTarget, Verdict
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeContentEvaluator,
    FakeModeratedContent,
    FakeModerationQueue,
    FakeModerationStatusNotifier,
)
from tests.fakes.posts import FakeImageStore

NOW = datetime(2026, 12, 15, 21, 0, tzinfo=UTC)


async def test_a_blank_text_is_allowed_without_calling_the_evaluator() -> None:
    log: list[str] = []
    queue = FakeModerationQueue(lambda: NOW, log)
    content = FakeModeratedContent(log)
    evaluator = FakeContentEvaluator()
    item = queue.add(kind=ContentKind.CHAT_MESSAGE)
    content.wait(item, ModerationTarget(text=""))
    worker = ModerationWorker(
        queue,
        content,
        FakeImageStore(),
        evaluator,
        listener=FakeApprovedContentListener(log),
        notifier=FakeModerationStatusNotifier(),
        now=lambda: NOW,
    )

    await worker.process_next()

    assert evaluator.evaluated_texts == []
    assert content.applied == [(item.id, Verdict.ALLOW)]


def _worker(
    kind: ContentKind, evaluator: FakeContentEvaluator
) -> tuple[ModerationWorker, FakeModeratedContent, int]:
    log: list[str] = []
    queue = FakeModerationQueue(lambda: NOW, log)
    content = FakeModeratedContent(log)
    item = queue.add(kind=kind)
    content.wait(item, ModerationTarget(text=""))
    worker = ModerationWorker(
        queue,
        content,
        FakeImageStore(),
        evaluator,
        listener=FakeApprovedContentListener(log),
        notifier=FakeModerationStatusNotifier(),
        now=lambda: NOW,
    )
    return worker, content, item.id


async def test_a_blank_direct_message_is_allowed_without_the_evaluator() -> None:
    evaluator = FakeContentEvaluator()
    worker, content, item_id = _worker(ContentKind.DIRECT_MESSAGE, evaluator)

    await worker.process_next()

    assert evaluator.evaluated_texts == []
    assert content.applied == [(item_id, Verdict.ALLOW)]


@pytest.mark.parametrize("kind", [ContentKind.POST, ContentKind.STORY])
async def test_the_exception_is_only_for_the_chats(kind: ContentKind) -> None:
    """Any other kind keeps evaluating its text, even a blank one."""
    evaluator = FakeContentEvaluator(texts={"": Verdict.FLAGGED})
    worker, content, item_id = _worker(kind, evaluator)

    await worker.process_next()

    assert evaluator.evaluated_texts == [""]
    assert content.applied == [(item_id, Verdict.FLAGGED)]
