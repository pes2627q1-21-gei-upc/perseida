"""PubSubModerationStatusNotifier over a fake ``ModeratedContent`` (TG-81, 6/8, #712).

The notifier does not read any table: it asks the content for the author and the
effective status (``ModeratedContent.outcome``) and publishes the frame
``moderation.status`` on the internal channel of the author. How each module finds
them is checked against PostgreSQL in
``tests/integration/moderation/test_status_notifier.py``.
"""

import json
import uuid
from datetime import UTC, datetime

import pytest

from app.domain.moderation.models import ContentKind, ContentOutcome, QueueItem
from app.domain.realtime.models import direct_user_channel
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.moderation.status_notifier import (
    PubSubModerationStatusNotifier,
)
from tests.fakes.moderation import FakeModeratedContent
from tests.fakes.pubsub import FakePubSub

NOW = datetime(2026, 12, 9, 18, 0, tzinfo=UTC)


def _item(kind: ContentKind = ContentKind.POST) -> QueueItem:
    return QueueItem(
        id=1,
        kind=kind,
        content_id=uuid.uuid4(),
        version=1,
        attempts=0,
        next_attempt_at=NOW,
    )


@pytest.mark.parametrize("kind", list(ContentKind))
@pytest.mark.parametrize(
    "status", [ModerationStatus.APPROVED, ModerationStatus.IN_REVIEW]
)
async def test_tg81_t6_a_resolved_content_is_told_to_its_author_only(
    kind: ContentKind, status: ModerationStatus
) -> None:
    content, pubsub = FakeModeratedContent(), FakePubSub()
    item, author = _item(kind), uuid.uuid4()
    content.outcomes[(kind, item.content_id)] = ContentOutcome(
        author_id=author, status=status
    )

    await PubSubModerationStatusNotifier(content, pubsub).resolved(item.ref)

    assert [channel for channel, _ in pubsub.published] == [direct_user_channel(author)]
    envelope = json.loads(pubsub.published[0][1])
    assert envelope["from"] is None
    assert envelope["frame"] == {
        "type": "moderation.status",
        "payload": {
            "content_type": kind.value,
            "content_id": str(item.content_id),
            "moderation_status": status.value,
        },
    }


async def test_tg81_t6_content_that_waits_again_for_a_verdict_is_told_to_nobody() -> (
    None
):
    # the verdict was of an older version: the author edited it in between
    content, pubsub = FakeModeratedContent(), FakePubSub()
    item = _item()
    content.outcomes[(item.kind, item.content_id)] = ContentOutcome(
        author_id=uuid.uuid4(), status=ModerationStatus.PENDING
    )

    await PubSubModerationStatusNotifier(content, pubsub).resolved(item.ref)

    assert pubsub.published == []


async def test_tg81_t6_content_that_is_gone_is_told_to_nobody() -> None:
    pubsub = FakePubSub()

    await PubSubModerationStatusNotifier(FakeModeratedContent(), pubsub).resolved(
        _item().ref
    )

    assert pubsub.published == []
