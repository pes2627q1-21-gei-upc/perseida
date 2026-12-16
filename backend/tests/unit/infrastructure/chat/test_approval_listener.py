"""ChatApprovalListener: the chats' ApprovedContentListener (TG-81, task 5/8, #711).

When the moderation worker approves a chat message of an event or an outing, the
listener has ``ApprovedMessagePublisher`` fan it out to its room. A direct message
is delivered by its outbox and a post has no real time: for them it does nothing.
A real publisher over the in-memory fakes (``ChatFakes`` is repository and
pub/sub), so what is checked is what reaches the room.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.chat.chat_service import ApprovedMessagePublisher
from app.application.shared.errors import ExternalServiceError
from app.domain.chat.models import ChatAuthor, ChatMessage

# The module is imported, not ``ModeratedRef``: while it is missing (TG-812), each
# test fails on its own instead of breaking the collection.
from app.domain.moderation import models as moderation_models
from app.domain.moderation.models import ContentKind
from app.domain.moderation.ports import ApprovedContentListener
from app.domain.shared.moderation import ModerationStatus
from app.infrastructure.chat.approval_listener import ChatApprovalListener
from tests.fakes.chat import ChatFakes


@pytest.fixture
def env() -> ChatFakes:
    return ChatFakes()


@pytest.fixture
def listener(env: ChatFakes) -> ChatApprovalListener:
    return ChatApprovalListener(ApprovedMessagePublisher(env, env))


def _approved(env: ChatFakes) -> ChatMessage:
    message = ChatMessage(
        id=uuid.uuid7(),
        room_id=env.room.id,
        author=ChatAuthor(id=env.user, name="Ada"),
        client_message_id=uuid.uuid4(),
        text="missatge sintetic aprovat",
        sent_at=datetime.now(UTC) - timedelta(seconds=5),
        moderation_status=ModerationStatus.APPROVED,
    )
    env.messages.append(message)
    return message


def _item(kind: ContentKind, content_id: uuid.UUID) -> moderation_models.ModeratedRef:
    # TG-812: the listener is told a ModeratedRef, not the item of the queue.
    return moderation_models.ModeratedRef(kind=kind, content_id=content_id, version=1)


def test_tg81_t5_it_is_an_approved_content_listener(
    listener: ChatApprovalListener,
) -> None:
    candidate: ApprovedContentListener = listener

    assert candidate is listener


async def test_tg81_t5_an_approved_chat_message_is_fanned_out_to_its_room(
    listener: ChatApprovalListener, env: ChatFakes
) -> None:
    # TG-81 (#711): el missatge de xat aprovat arriba a la sala, sense origen
    message = _approved(env)

    await listener.approved(_item(ContentKind.CHAT_MESSAGE, message.id))

    assert env.approved_lookups == [message.id]
    assert env.channels == [f"room:chat:event:{env.event}"]
    [published] = [json.loads(raw) for raw in env.published]
    assert published["from"] is None
    assert published["frame"]["payload"]["id"] == str(message.id)


@pytest.mark.parametrize("kind", [ContentKind.DIRECT_MESSAGE, ContentKind.POST])
async def test_tg81_t5_a_direct_message_or_a_post_is_not_fanned_out(
    listener: ChatApprovalListener, env: ChatFakes, kind: ContentKind
) -> None:
    # TG-81 (#711): el directe el lliura l'outbox; les publicacions no tenen temps
    # real. Ni tan sols es busca (el mateix id podria ser d'un missatge de xat).
    message = _approved(env)

    await listener.approved(_item(kind, message.id))

    assert env.approved_lookups == []
    assert env.calls == []
    assert env.published == []


async def test_tg81_t5_a_failure_of_the_publisher_reaches_the_worker(
    listener: ChatApprovalListener, env: ChatFakes
) -> None:
    # TG-81 (#711): el listener no s'empassa l'error; el worker el registra
    message = _approved(env)
    env.fail_publish = True

    with pytest.raises(ExternalServiceError) as error:
        await listener.approved(_item(ContentKind.CHAT_MESSAGE, message.id))

    assert error.value.code == "PUBSUB_UNAVAILABLE"
