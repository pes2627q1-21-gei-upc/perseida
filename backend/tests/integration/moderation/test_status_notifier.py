"""The adapter that tells the author the verdict of her content (TG-81, 6/8, #712).

``resolved(ref)`` (a ``ModeratedRef`` since TG-812) reads, once the worker has
applied a verdict, the author and the effective status of the content (that of its
pending revision, if it has one) and publishes the frame ``moderation.status`` on
the internal channel of the author, ``direct-user:<author id>``, with ``from`` None.
It publishes nothing if the content no longer exists or if its effective status is
``pending`` again (the verdict was of an older version: the author edited it in
between).

Real PostgreSQL; the bus is the in-memory ``FakePubSub`` (the frame over a real
WebSocket and Redis is checked in
``tests/integration/chat/test_moderation_status_ws.py``). The content is created
through its repositories, as in ``test_moderated_content.py``, whose fixture removes
the queued rows and its own users, events, rooms, conversations and messages.
"""

# Fixtures imported from the sibling module are used as arguments by name.
# ruff: noqa: F811

import json
import os
import uuid
from typing import Any

import pytest
from sqlalchemy import text

from app.domain.moderation.models import ContentKind, ContentOutcome
from app.domain.moderation.ports import ModerationStatusNotifier
from app.domain.realtime.models import Frame, FrameType, direct_user_channel
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.moderation import status_notifier
from tests.fakes.pubsub import FakePubSub
from tests.integration.moderation.test_moderated_content import (  # noqa: F401
    APPROVED,
    CHAT,
    DELETE_CONTENT,
    DIRECT,
    IN_REVIEW,
    MESSAGES,
    PENDING,
    POST,
    Env,
    _chat_message,
    _direct_message,
    _item,
    _post,
    _with_revision,
    env,
)
from tests.integration.test_post_repository import (  # noqa: F401
    _migrated,
    _preexisting_data_is_kept,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

# Literal queries per table: table names never come from a variable.
AUTHOR_OF = {
    CHAT: text("SELECT author_id FROM chat_messages WHERE id = :id"),
    DIRECT: text("SELECT sender_id FROM direct_messages WHERE id = :id"),
}


def _notifier(env: Env, pubsub: FakePubSub) -> ModerationStatusNotifier:
    notifier: ModerationStatusNotifier = status_notifier.PubSubModerationStatusNotifier(
        env.content(), pubsub
    )
    return notifier


async def _author_of(env: Env, kind: ContentKind, message_id: uuid.UUID) -> uuid.UUID:
    async with env.engine.connect() as connection:
        author = await connection.scalar(AUTHOR_OF[kind], {"id": message_id})
    assert isinstance(author, uuid.UUID)
    return author


async def _message(
    env: Env, kind: ContentKind, status: ModerationStatus
) -> tuple[uuid.UUID, uuid.UUID]:
    """A stored message with ``status``: (its id, its author)."""
    if kind is CHAT:
        message_id = await _chat_message(env, status)
    else:
        message_id = await _direct_message(env, status)
    return message_id, await _author_of(env, kind, message_id)


def _assert_told(
    pubsub: FakePubSub,
    author: uuid.UUID,
    kind: ContentKind,
    content_id: uuid.UUID,
    status: ModerationStatus,
) -> None:
    """One frame ``moderation.status``, on the channel of the author only."""
    assert [channel for channel, _ in pubsub.published] == [direct_user_channel(author)]
    envelope: dict[str, Any] = json.loads(pubsub.published[0][1])
    assert set(envelope) == {"from", "frame"}
    assert envelope["from"] is None
    frame = envelope["frame"]
    # what the realtime session of the author validates before sending it
    assert Frame.model_validate(frame).type is FrameType.MODERATION_STATUS
    assert {key: value for key, value in frame.items() if value is not None} == {
        "type": "moderation.status",
        "payload": {
            "content_type": kind.value,
            "content_id": str(content_id),
            "moderation_status": status.value,
        },
    }


# --- the three kinds of content -----------------------------------------------


@pytest.mark.parametrize("status", [APPROVED, IN_REVIEW])
@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_status_a_resolved_message_is_told_to_its_author(
    kind: ContentKind, status: ModerationStatus, env: Env
) -> None:
    # TG-81 (#712): xat d'esdeveniment o de sortida i directe; allow i flagged
    message_id, author = await _message(env, kind, status)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(kind, message_id).ref)

    _assert_told(pubsub, author, kind, message_id, status)


@pytest.mark.parametrize("status", [APPROVED, IN_REVIEW])
async def test_tg81_status_a_resolved_post_is_told_to_its_author(
    status: ModerationStatus, env: Env
) -> None:
    # TG-81 (#712): publicacio nova; allow i flagged
    post = await _post(env, moderation_status=status)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(POST, post.id).ref)

    _assert_told(pubsub, post.author.id, POST, post.id, status)


async def test_tg81_status_a_flagged_revision_tells_the_status_of_the_revision(
    env: Env,
) -> None:
    # TG-81 (#712): la publicacio continua aprovada, pero el que s'ha resolt es la
    # revisio: l'estat efectiu es el seu (en revisio)
    post = await _with_revision(env, IN_REVIEW)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(POST, post.id, 2).ref)

    _assert_told(pubsub, post.author.id, POST, post.id, IN_REVIEW)


async def test_tg81_status_an_allowed_revision_tells_approved(env: Env) -> None:
    # TG-81 (#712): la revisio aprovada ja es el text; sense revisio, l'aprovat
    post = await _post(env, moderation_status=APPROVED, version=2)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(POST, post.id, 2).ref)

    _assert_told(pubsub, post.author.id, POST, post.id, APPROVED)


# --- nothing is told ------------------------------------------------------------


@pytest.mark.parametrize("kind", [POST, CHAT, DIRECT])
async def test_tg81_status_a_deleted_content_is_told_to_nobody(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 (#712): esborrat entre el veredicte i l'avis: no hi ha a qui dir-ho
    if kind is POST:
        content_id = (await _post(env, moderation_status=APPROVED)).id
    else:
        content_id, _ = await _message(env, kind, APPROVED)
    await env.execute(DELETE_CONTENT[kind], id=content_id)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(kind, content_id).ref)

    assert pubsub.published == []


async def test_tg81_status_an_unknown_content_is_told_to_nobody(env: Env) -> None:
    # TG-81 (#712): un id que no ha existit mai tampoc publica res
    pubsub = FakePubSub()

    for kind in (POST, CHAT, DIRECT):
        await _notifier(env, pubsub).resolved(_item(kind, uuid.uuid7()).ref)

    assert pubsub.published == []


async def test_tg81_status_a_verdict_of_an_older_post_version_is_told_to_nobody(
    env: Env,
) -> None:
    # TG-81 (#712): l'autora l'ha tornat a editar (versio 2, pendent); el veredicte
    # de la versio 1 no s'ha aplicat i l'estat efectiu torna a ser pendent
    post = await _post(env, version=2)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(POST, post.id, 1).ref)

    assert pubsub.published == []


async def test_tg81_status_a_verdict_of_an_older_revision_is_told_to_nobody(
    env: Env,
) -> None:
    # TG-81 (#712): aprovada amb una revisio nova pendent: l'estat efectiu es el
    # de la revisio (pendent), no el de la publicacio aprovada
    post = await _with_revision(env, PENDING)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(POST, post.id, 1).ref)

    assert pubsub.published == []


@pytest.mark.parametrize("resolved_later", ["approved_post", "revision_in_review"])
async def test_tg81_status_an_old_verdict_of_a_resolved_post_is_told_to_nobody(
    resolved_later: str, env: Env
) -> None:
    # TG-81 (#712): la publicacio ja es a la versio 2 amb un estat resolt (aprovada
    # o amb la revisio en revisio); el veredicte de la versio 1 no es el seu i no
    # se n'avisa (mateix criteri de versio que ``SqlModeratedContent.load``)
    if resolved_later == "approved_post":
        post = await _post(env, moderation_status=APPROVED, version=2)
    else:
        post = await _with_revision(env, IN_REVIEW)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(POST, post.id, 1).ref)

    assert pubsub.published == []


@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_status_a_pending_message_is_told_to_nobody(
    kind: ContentKind, env: Env
) -> None:
    # TG-81 (#712): estat efectiu pendent (cap veredicte escrit): res
    message_id, _ = await _message(env, kind, PENDING)
    pubsub = FakePubSub()

    await _notifier(env, pubsub).resolved(_item(kind, message_id).ref)

    assert pubsub.published == []


# --- ModeratedContent.outcome: how each module finds the author and the status ----


@pytest.mark.parametrize("status", [PENDING, APPROVED, IN_REVIEW])
@pytest.mark.parametrize("kind", MESSAGES)
async def test_tg81_t6_outcome_of_a_message_is_its_author_and_status(
    kind: ContentKind, status: ModerationStatus, env: Env
) -> None:
    message_id, author = await _message(env, kind, status)

    outcome = await env.content().outcome(_item(kind, message_id).ref)

    assert outcome == ContentOutcome(author_id=author, status=status)


@pytest.mark.parametrize("status", [PENDING, APPROVED, IN_REVIEW])
async def test_tg81_t6_outcome_of_a_post_is_its_author_and_status(
    status: ModerationStatus, env: Env
) -> None:
    post = await _post(env, moderation_status=status)

    outcome = await env.content().outcome(_item(POST, post.id).ref)

    assert outcome == ContentOutcome(author_id=post.author.id, status=status)


async def test_tg81_t6_outcome_of_a_post_with_a_revision_is_that_of_the_revision(
    env: Env,
) -> None:
    # the post stays approved; what was resolved is its edit
    post = await _with_revision(env, IN_REVIEW)

    outcome = await env.content().outcome(_item(POST, post.id, 2).ref)

    assert outcome == ContentOutcome(author_id=post.author.id, status=IN_REVIEW)


@pytest.mark.parametrize("kind", [POST, CHAT, DIRECT])
async def test_tg81_t6_outcome_of_a_content_that_does_not_exist_is_none(
    kind: ContentKind, env: Env
) -> None:
    assert await env.content().outcome(_item(kind, uuid.uuid7()).ref) is None
