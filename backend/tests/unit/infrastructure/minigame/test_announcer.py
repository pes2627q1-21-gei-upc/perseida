"""The challenge and result messages of the minigame in the direct chat (TG-97)."""

import uuid
from datetime import timedelta

import pytest
from sqlalchemy.exc import OperationalError

from app.application.direct_chat.direct_chat_service import DirectChatService
from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.direct_chat.models import DirectMessageKind, UserBlock
from app.domain.minigame.models import ROUND_SIZE, Challenge, Play
from app.domain.shared.language import Language
from app.domain.users.models import User
from app.infrastructure.minigame.announcer import DirectChatChallengeAnnouncer
from tests.factories.minigame import (
    CHALLENGER_ID,
    CREATED_AT,
    OPPONENT_ID,
    make_challenge,
)
from tests.fakes.direct_chat import DirectChatHarness
from tests.fakes.users import InMemoryUserRepository

RESULT_EN = "Challenge over: me 9, you 4."


def _user(user_id: uuid.UUID, language: Language) -> User:
    user = User.create(google_sub=f"sub-{user_id}", email=f"{user_id}@example.test")
    return user.model_copy(update={"id": user_id, "preferred_language": language})


@pytest.fixture
def env() -> DirectChatHarness:
    harness = DirectChatHarness()
    harness.users.existing.update({CHALLENGER_ID, OPPONENT_ID})
    return harness


def _announcer(
    env: DirectChatHarness,
    challenger: Language = Language.CA,
    opponent: Language = Language.ES,
) -> DirectChatChallengeAnnouncer:
    chat = DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
    )
    users = InMemoryUserRepository(
        _user(CHALLENGER_ID, challenger), _user(OPPONENT_ID, opponent)
    )
    return DirectChatChallengeAnnouncer(chat, users)


def _complete(
    challenger: int, opponent: int, untimed: frozenset[uuid.UUID] = frozenset()
) -> Challenge:
    def play(user_id: uuid.UUID, score: int, minutes: int) -> Play:
        return Play(
            user_id=user_id,
            started_at=CREATED_AT,
            untimed=user_id in untimed,
            answers=(1,) * score + (None,) * (ROUND_SIZE - score),
            score=score,
            finished_at=CREATED_AT + timedelta(minutes=minutes),
        )

    return make_challenge().model_copy(
        update={
            "plays": (
                play(CHALLENGER_ID, challenger, 1),
                play(OPPONENT_ID, opponent, 2),
            )
        }
    )


async def test_c1_the_challenge_goes_from_the_challenger_in_the_opponents_language(
    env: DirectChatHarness,
) -> None:
    challenge = make_challenge()

    await _announcer(env, opponent=Language.ES).challenge_sent(challenge)

    [message] = env.messages.messages
    assert message.sender_id == CHALLENGER_ID
    assert message.kind is DirectMessageKind.MINIGAME_CHALLENGE
    assert message.minigame_challenge_id == challenge.id
    assert message.text == "¡Te he retado al minijuego de astronomía!"


async def test_c3_the_result_goes_from_the_last_player_with_both_scores(
    env: DirectChatHarness,
) -> None:
    challenge = _complete(challenger=4, opponent=9)

    await _announcer(env, challenger=Language.CA).result_ready(challenge, OPPONENT_ID)

    [message] = env.messages.messages
    assert message.sender_id == OPPONENT_ID
    assert message.kind is DirectMessageKind.MINIGAME_RESULT
    assert message.minigame_challenge_id == challenge.id
    assert message.text == "Repte acabat: jo 9, tu 4."


@pytest.mark.parametrize(
    ("untimed", "text"),
    [
        (frozenset({OPPONENT_ID}), f"{RESULT_EN} I played without the time limit."),
        (frozenset({CHALLENGER_ID}), f"{RESULT_EN} You played without the time limit."),
        (
            frozenset({CHALLENGER_ID, OPPONENT_ID}),
            f"{RESULT_EN} We both played without the time limit.",
        ),
    ],
    ids=["the sender", "the recipient", "both"],
)
async def test_c6_the_result_says_who_played_without_the_time_limit(
    env: DirectChatHarness, untimed: frozenset[uuid.UUID], text: str
) -> None:
    challenge = _complete(challenger=4, opponent=9, untimed=untimed)

    await _announcer(env, challenger=Language.EN).result_ready(challenge, OPPONENT_ID)

    assert env.messages.messages[0].text == text


async def test_c3_a_challenge_without_result_posts_nothing(
    env: DirectChatHarness,
) -> None:
    await _announcer(env).result_ready(make_challenge(), OPPONENT_ID)

    assert env.messages.messages == []


async def test_c3_after_a_block_the_result_is_not_posted(
    env: DirectChatHarness,
) -> None:
    await env.blocks.block(UserBlock.create(CHALLENGER_ID, OPPONENT_ID))

    await _announcer(env).result_ready(_complete(5, 6), OPPONENT_ID)

    assert env.messages.messages == []


async def test_a_user_that_is_gone_reads_the_message_in_catalan(
    env: DirectChatHarness,
) -> None:
    chat = _announcer(env)
    chat._users = InMemoryUserRepository()  # noqa: SLF001 - nobody to look up

    await chat.challenge_sent(make_challenge())

    assert env.messages.messages[0].text == "T'he reptat al minijoc d'astronomia!"


class _UnreachableUsers:
    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        raise OperationalError("SELECT", {}, OSError("connection refused"))


async def test_an_unreachable_database_reaches_the_service_as_unavailable(
    env: DirectChatHarness,
) -> None:
    # Review of PR #279: after storing, the service only lets ExternalServiceError
    # pass, so the language read maps the real driver error (ADR-0018).
    chat = DirectChatService(
        env.conversations,
        env.messages,
        env.blocks,
        env.users,
        env.chat,
        env.broadcaster,
        env.push,
    )
    announcer = DirectChatChallengeAnnouncer(chat, _UnreachableUsers())

    with pytest.raises(ExternalServiceError) as error:
        await announcer.challenge_sent(make_challenge())

    assert error.value.code == DATABASE_UNAVAILABLE
    assert env.messages.messages == []
