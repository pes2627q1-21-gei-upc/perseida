"""TG-97: the minigame posts its challenge and result in the direct chat."""

import uuid

import pytest

from app.application.direct_chat.direct_chat_service import DirectChatService
from app.domain.direct_chat.models import DirectMessageKind, UserBlock
from app.domain.shared.moderation import ModerationStatus
from tests.fakes.direct_chat import DirectChatHarness

ALICE = uuid.uuid7()
BOB = uuid.uuid7()
CHALLENGE = uuid.uuid7()


@pytest.fixture
def env() -> DirectChatHarness:
    harness = DirectChatHarness()
    harness.users.existing.update({ALICE, BOB})
    return harness


@pytest.fixture
def service(env: DirectChatHarness) -> DirectChatService:
    return DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.chat,
        env.broadcaster,
        env.push,
    )


async def test_tg97_the_message_is_stored_with_its_kind_and_challenge(
    env: DirectChatHarness, service: DirectChatService
) -> None:
    conversation, _ = await env.conversations.get_or_create(ALICE, BOB)

    message = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_CHALLENGE,
        challenge_id=CHALLENGE,
        text="T'he reptat al minijoc d'astronomia!",
    )

    assert message is not None
    assert message.conversation_id == conversation.id
    assert message.sender_id == ALICE
    assert message.kind is DirectMessageKind.MINIGAME_CHALLENGE
    assert message.minigame_challenge_id == CHALLENGE
    assert message.text == "T'he reptat al minijoc d'astronomia!"
    # It goes through the outbox, as any message: delivery and push.
    assert env.messages.outbox == [(message, None)]


async def test_tg97_the_server_text_skips_the_rate_limit_and_the_moderation(
    env: DirectChatHarness, service: DirectChatService
) -> None:
    env.chat.allowed = False
    env.chat.approved = False

    message = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_RESULT,
        challenge_id=CHALLENGE,
        text="Repte acabat: jo 7, tu 5.",
    )

    assert message is not None
    assert "rate" not in env.log
    assert "moderate" not in env.log


async def test_tg97_a_retry_does_not_post_the_message_twice(
    env: DirectChatHarness, service: DirectChatService
) -> None:
    first = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_CHALLENGE,
        challenge_id=CHALLENGE,
        text="Repte",
    )
    again = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_CHALLENGE,
        challenge_id=CHALLENGE,
        text="Repte",
    )

    assert again == first
    assert len(env.messages.messages) == 1


async def test_tg97_the_challenge_and_its_result_are_two_messages(
    env: DirectChatHarness, service: DirectChatService
) -> None:
    for kind in (
        DirectMessageKind.MINIGAME_CHALLENGE,
        DirectMessageKind.MINIGAME_RESULT,
    ):
        await service.post_minigame_message(
            ALICE, BOB, kind=kind, challenge_id=CHALLENGE, text="Repte"
        )

    assert [m.kind for m in env.messages.messages] == [
        DirectMessageKind.MINIGAME_CHALLENGE,
        DirectMessageKind.MINIGAME_RESULT,
    ]


@pytest.mark.parametrize(("blocker", "blocked"), [(ALICE, BOB), (BOB, ALICE)])
async def test_tg97_nothing_is_posted_if_either_user_blocks_the_other(
    env: DirectChatHarness,
    service: DirectChatService,
    blocker: uuid.UUID,
    blocked: uuid.UUID,
) -> None:
    await env.blocks.block(UserBlock.create(blocker, blocked))

    message = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_RESULT,
        challenge_id=CHALLENGE,
        text="Repte acabat",
    )

    assert message is None
    assert env.messages.messages == []


async def test_tg97_a_text_kind_is_not_a_minigame_message(
    service: DirectChatService,
) -> None:
    with pytest.raises(ValueError, match="minigame kind"):
        await service.post_minigame_message(
            ALICE, BOB, kind=DirectMessageKind.TEXT, challenge_id=CHALLENGE, text="Hola"
        )


async def test_tg97_a_text_with_a_guessed_key_does_not_stop_the_result(
    env: DirectChatHarness, service: DirectChatService
) -> None:
    # Review of PR #279: the key used to be uuid5(namespace, "kind:challenge"), which
    # a player could compute and send first with a text of their own.
    guessed = uuid.uuid5(
        uuid.UUID("01a1c0de-97c4-7a00-8000-000000000097"),
        f"minigame_result:{CHALLENGE}",
    )
    conversation, _ = await env.conversations.get_or_create(ALICE, BOB)
    await service.send_message(
        ALICE, conversation.id, "Res a veure", client_message_id=guessed
    )

    result = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_RESULT,
        challenge_id=CHALLENGE,
        text="Repte acabat: jo 7, tu 5.",
    )

    assert result is not None
    assert result.kind is DirectMessageKind.MINIGAME_RESULT
    assert len(env.messages.messages) == 2


async def test_tg97_the_key_of_a_minigame_message_cannot_be_guessed(
    service: DirectChatService,
) -> None:
    first = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_CHALLENGE,
        challenge_id=CHALLENGE,
        text="Repte",
    )
    other = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_CHALLENGE,
        challenge_id=uuid.uuid7(),
        text="Repte",
    )

    assert first is not None and other is not None
    assert first.client_message_id != other.client_message_id
    assert first.client_message_id.version == 7


async def test_tg97_a_minigame_message_comes_approved_and_is_not_moderated(
    service: DirectChatService,
) -> None:
    # TG-81: the server wrote it, so it is delivered at once like an approved one.
    message = await service.post_minigame_message(
        ALICE,
        BOB,
        kind=DirectMessageKind.MINIGAME_CHALLENGE,
        challenge_id=CHALLENGE,
        text="Repte",
    )

    assert message is not None
    assert message.moderation_status is ModerationStatus.APPROVED
