"""Post: ``updated_at`` for last-write-wins and the optional ``client_id``
(TG-66, tasca 787)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.domain.posts.models import Post, PostAuthor

NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
AUTHOR = PostAuthor(id=uuid.uuid7(), name="Estel")
EVENT_ID = uuid.uuid7()


def _post(**overrides: Any) -> Post:
    fields: dict[str, Any] = {
        "event_id": EVENT_ID,
        "author": AUTHOR,
        "text": "Hem vist tres meteors",
        "now": NOW,
    }
    fields.update(overrides)
    return Post.create(**fields)


def test_tg66_a_new_post_was_last_updated_when_it_was_created() -> None:
    post = _post()

    assert post.updated_at == post.created_at == NOW


def test_tg66_editing_sets_updated_at_to_the_write_time_and_leaves_edited_at() -> None:
    post = _post()
    at = NOW + timedelta(minutes=3)

    edited = post.submit_edit("Ara en són quatre", at=at)

    assert edited.text == "Ara en són quatre"
    assert edited.updated_at == at
    # TG-81: edited_at only moves when the new text is published.
    assert edited.edited_at == post.edited_at
    assert edited.created_at == NOW


def test_tg66_a_post_has_no_client_id_by_default() -> None:
    assert _post().client_id is None


def test_tg66_a_post_keeps_the_client_id_it_was_created_with() -> None:
    client_id = uuid.uuid4()

    post = _post(client_id=client_id)

    assert post.client_id == client_id
    edited = post.submit_edit("Editat", at=NOW + timedelta(minutes=1))
    assert edited.client_id == client_id
