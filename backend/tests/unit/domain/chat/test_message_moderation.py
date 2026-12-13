"""Moderation status of an event or outing chat message, TG-81 (task #707)."""

import uuid

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.domain.chat.models import ChatAuthor, ChatMessage

# The module is imported, not ModerationStatus: while it is missing, each test
# fails on its own instead of breaking the collection.
from app.domain.shared import moderation
from app.domain.shared.moderation import Verdict


def _message() -> ChatMessage:
    return ChatMessage.create(
        room_id=uuid.uuid7(),
        author=ChatAuthor(id=uuid.uuid7(), name="Ada"),
        text="Quin cel tan clar!",
        client_message_id=uuid.uuid4(),
    )


def _in_status(status: str) -> ChatMessage:
    return _message().model_copy(
        update={"moderation_status": moderation.ModerationStatus(status)}
    )


def test_tg81_a_new_message_is_pending() -> None:
    # TG-81 criteris 3-5: fail-closed
    assert _message().moderation_status is moderation.ModerationStatus.PENDING


def test_tg81_a_message_built_without_status_is_pending() -> None:
    data = _message().model_dump()
    data.pop("moderation_status", None)

    message = ChatMessage.model_validate(data)

    assert message.moderation_status is moderation.ModerationStatus.PENDING


@pytest.mark.parametrize("status", ["pending", "approved", "in_review"])
def test_tg81_a_stored_status_is_restored(status: str) -> None:
    data = {**_message().model_dump(), "moderation_status": status}

    message = ChatMessage.model_validate(data)

    assert message.moderation_status is moderation.ModerationStatus(status)


def test_tg812_c4_a_stored_rejected_status_is_restored() -> None:
    # TG-812 criteri 4: el rebuig d'una persona es desa (substitueix el test de
    # TG-81 que deia que no hi havia estat rejected)
    data = {**_message().model_dump(), "moderation_status": "rejected"}

    message = ChatMessage.model_validate(data)

    assert message.moderation_status is moderation.ModerationStatus("rejected")


@pytest.mark.parametrize("status", ["", "REJECTED", "hidden"])
def test_tg812_c4_an_unknown_status_is_refused(status: str) -> None:
    data = {**_message().model_dump(), "moderation_status": status}

    with pytest.raises(PydanticValidationError):
        ChatMessage.model_validate(data)


@pytest.mark.parametrize(
    ("verdict", "expected"),
    [(Verdict.ALLOW, "approved"), (Verdict.FLAGGED, "in_review")],
)
def test_tg81_a_verdict_resolves_a_pending_message(
    verdict: Verdict, expected: str
) -> None:
    message = _message()

    result = message.apply_verdict(verdict)

    assert result.moderation_status is moderation.ModerationStatus(expected)
    assert message.moderation_status is moderation.ModerationStatus.PENDING
    assert result is not message


@pytest.mark.parametrize("verdict", list(Verdict))
@pytest.mark.parametrize("status", ["approved", "in_review", "rejected"])
def test_tg81_a_late_or_repeated_verdict_is_ignored(
    status: str, verdict: Verdict
) -> None:
    message = _in_status(status)

    result = message.apply_verdict(verdict)

    assert result == message
    assert result.moderation_status is moderation.ModerationStatus(status)


@pytest.mark.parametrize("hidden", [False, True])
@pytest.mark.parametrize("verdict", list(Verdict))
def test_tg81_a_verdict_changes_only_the_status(verdict: Verdict, hidden: bool) -> None:
    # hidden (TG-740) és ortogonal a l'estat de moderació
    message = _message().model_copy(update={"hidden": hidden})

    result = message.apply_verdict(verdict)

    exclude = {"moderation_status"}
    assert result.model_dump(exclude=exclude) == message.model_dump(exclude=exclude)
