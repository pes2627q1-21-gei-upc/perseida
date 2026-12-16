"""ModeratedContentByKind, the dispatcher of the moderation worker (TG-81, 4/8).

The worker sees one ``ModeratedContent``; each content module implements it for
its own kind and the dispatcher, built in ``app.main``, picks by ``item.kind``.
"""

import uuid
from datetime import UTC, datetime
from typing import TYPE_CHECKING

import pytest

from app.domain.moderation.models import (
    ContentKind,
    ContentOutcome,
    ModerationTarget,
    QueueItem,
)
from app.domain.shared.moderation import ModerationStatus, Verdict
from app.infrastructure.moderation.content_by_kind import ModeratedContentByKind

if TYPE_CHECKING:
    # Only in annotations (lazy in Python 3.14), as in ``tests/fakes/moderation``.
    from app.domain.moderation.models import ModeratedRef

NOW = datetime(2026, 12, 9, 18, 0, tzinfo=UTC)


class RecordingContent:
    def __init__(self, text: str) -> None:
        self.text = text
        self.author = uuid.uuid4()
        self.applied: list[tuple[QueueItem, Verdict]] = []

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        return ModerationTarget(text=self.text)

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: datetime,
        category: str | None = None,
    ) -> None:
        self.applied.append((item, verdict))

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        return ContentOutcome(author_id=self.author, status=ModerationStatus.APPROVED)


def _item(kind: ContentKind) -> QueueItem:
    return QueueItem(
        id=1,
        kind=kind,
        content_id=uuid.uuid4(),
        version=1,
        attempts=0,
        next_attempt_at=NOW,
    )


def _by_kind() -> tuple[ModeratedContentByKind, dict[ContentKind, RecordingContent]]:
    adapters = {kind: RecordingContent(kind.value) for kind in ContentKind}
    return ModeratedContentByKind(dict(adapters)), adapters


@pytest.mark.parametrize("kind", list(ContentKind))
async def test_tg81_load_goes_to_the_adapter_of_the_kind(kind: ContentKind) -> None:
    content, _ = _by_kind()

    assert await content.load(_item(kind)) == ModerationTarget(text=kind.value)


@pytest.mark.parametrize("kind", list(ContentKind))
async def test_tg81_apply_goes_only_to_the_adapter_of_the_kind(
    kind: ContentKind,
) -> None:
    content, adapters = _by_kind()
    item = _item(kind)

    await content.apply(item, Verdict.ALLOW, now=NOW)

    assert {k: a.applied for k, a in adapters.items()} == {
        k: [(item, Verdict.ALLOW)] if k is kind else [] for k in ContentKind
    }


def test_tg81_a_kind_without_adapter_fails_when_built_not_when_a_post_arrives() -> None:
    adapters = {ContentKind.POST: RecordingContent("post")}

    with pytest.raises(ValueError, match="direct_message|chat_message"):
        ModeratedContentByKind(adapters)


@pytest.mark.parametrize("kind", list(ContentKind))
async def test_tg81_t6_outcome_goes_to_the_adapter_of_the_kind(
    kind: ContentKind,
) -> None:
    # TG-81 (#712): who wrote the content and its effective status, by kind
    content, adapters = _by_kind()

    outcome = await content.outcome(_item(kind).ref)

    assert outcome == ContentOutcome(
        author_id=adapters[kind].author, status=ModerationStatus.APPROVED
    )
