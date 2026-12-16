"""Moderation queue item and content kinds (TG-81, task 2/8, criterion ``cua``)."""

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import ValidationError

from app.domain.moderation.models import ContentKind, QueueItem

NOW = datetime(2026, 12, 6, 10, 0, 0, tzinfo=UTC)


def _item(**changes: Any) -> QueueItem:
    values: dict[str, Any] = {
        "id": 1,
        "kind": ContentKind.POST,
        "content_id": uuid.uuid4(),
        "version": 1,
        "attempts": 0,
        "next_attempt_at": NOW,
    }
    return QueueItem(**{**values, **changes})


def test_tg81_cua_content_kind_has_exactly_the_known_kinds() -> None:
    # TG-839: the 24-hour stories join the queue
    assert {kind.name: kind.value for kind in ContentKind} == {
        "CHAT_MESSAGE": "chat_message",
        "DIRECT_MESSAGE": "direct_message",
        "POST": "post",
        "STORY": "story",
    }


def test_tg81_cua_queue_item_is_immutable() -> None:
    item = _item()

    with pytest.raises(ValidationError):
        item.attempts = 5  # type: ignore[misc]


def test_tg81_cua_queue_item_keeps_its_values() -> None:
    content_id = uuid.uuid4()

    item = _item(id=7, kind=ContentKind.CHAT_MESSAGE, content_id=content_id, version=3)

    assert (item.id, item.kind, item.content_id, item.version) == (
        7,
        ContentKind.CHAT_MESSAGE,
        content_id,
        3,
    )
    assert item.attempts == 0
    assert item.next_attempt_at == NOW


@pytest.mark.parametrize("version", [0, -1])
def test_tg81_cua_queue_item_rejects_a_version_below_one(version: int) -> None:
    with pytest.raises(ValidationError):
        _item(version=version)


def test_tg81_cua_queue_item_rejects_negative_attempts() -> None:
    with pytest.raises(ValidationError):
        _item(attempts=-1)


def test_tg81_cua_queue_item_rejects_a_naive_next_attempt_at() -> None:
    with pytest.raises(ValidationError):
        _item(next_attempt_at=datetime(2026, 12, 6, 10, 0, 0))  # noqa: DTZ001
