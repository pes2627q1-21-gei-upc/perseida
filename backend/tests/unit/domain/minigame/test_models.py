"""Minigame: questions, challenge, plays, score and expiry (TG-97 criteris 2, 3 i 6)."""

import uuid
from datetime import timedelta

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.domain.minigame.models import (
    CHALLENGE_TTL,
    MINIGAME_ALREADY_PLAYED,
    MINIGAME_ANSWERS_INVALID,
    MINIGAME_CANNOT_CHALLENGE_SELF,
    MINIGAME_CHALLENGE_EXPIRED,
    MINIGAME_CHALLENGE_NOT_FOUND,
    MINIGAME_NOT_STARTED,
    ROUND_SIZE,
    TIME_GRACE,
    TIME_LIMIT,
    Challenge,
)
from app.domain.shared.errors import (
    BusinessRuleViolation,
    ConflictError,
    NotFoundError,
    ValidationError,
)
from app.domain.shared.language import Language
from tests.factories.minigame import (
    CHALLENGER_ID,
    CORRECT_OPTION,
    CREATED_AT,
    OPPONENT_ID,
    ROUND_IDS,
    make_challenge,
    make_question,
    make_translation,
    question_id,
    round_questions,
)

STRANGER_ID = question_id(999)
ALL_RIGHT = (CORRECT_OPTION,) * ROUND_SIZE
WRONG = (CORRECT_OPTION + 1) % 4


def _answers(right: int) -> tuple[int | None, ...]:
    """``right`` correct answers, then wrong ones."""
    return (CORRECT_OPTION,) * right + (WRONG,) * (ROUND_SIZE - right)


def _played(
    challenge: Challenge, user_id: uuid.UUID, right: int, after: timedelta = timedelta()
) -> Challenge:
    started = challenge.start(user_id, at=CREATED_AT + after, untimed=False)
    return started.finish(
        user_id,
        _answers(right),
        round_questions(),
        at=CREATED_AT + after + timedelta(seconds=30),
    )


def _score(challenge: Challenge, user_id: uuid.UUID) -> int | None:
    play = challenge.play_of(user_id)
    assert play is not None
    return play.score


# --- Questions ------------------------------------------------------------------


def test_question_returns_its_texts_in_each_language() -> None:
    question = make_question()

    for language in Language:
        assert question.in_language(language) == make_translation(language)


def test_question_needs_every_language() -> None:
    with pytest.raises(ValidationError) as error:
        make_question(translations={Language.CA: make_translation(Language.CA)})

    assert error.value.code == "MINIGAME_TRANSLATION_MISSING"


@pytest.mark.parametrize("correct_option", [-1, 4])
def test_the_right_answer_is_one_of_the_four_options(correct_option: int) -> None:
    with pytest.raises(PydanticValidationError):
        make_question(correct_option=correct_option)


def test_a_translation_has_four_different_options() -> None:
    with pytest.raises(PydanticValidationError):
        make_translation(options=("a", "b", "c"))
    with pytest.raises(ValidationError) as error:
        make_translation(options=("a", "b", "a", "c"))

    assert error.value.code == "MINIGAME_OPTIONS_DUPLICATED"


def test_a_translation_needs_a_statement() -> None:
    with pytest.raises(ValidationError) as error:
        make_translation(statement="   ")

    assert error.value.code == "MINIGAME_TEXT_EMPTY"


# --- Challenge ------------------------------------------------------------------


def test_c1_a_challenge_has_the_two_players_and_the_same_round_for_both() -> None:
    challenge = make_challenge()

    assert challenge.challenger_id == CHALLENGER_ID
    assert challenge.opponent_id == OPPONENT_ID
    assert challenge.question_ids == ROUND_IDS
    assert challenge.plays == ()
    assert challenge.is_participant(CHALLENGER_ID)
    assert challenge.is_participant(OPPONENT_ID)
    assert not challenge.is_participant(STRANGER_ID)


def test_c1_nobody_can_challenge_themselves() -> None:
    with pytest.raises(BusinessRuleViolation) as error:
        make_challenge(opponent_id=CHALLENGER_ID)

    assert error.value.code == MINIGAME_CANNOT_CHALLENGE_SELF


@pytest.mark.parametrize(
    "question_ids",
    [ROUND_IDS[:-1], ROUND_IDS[:-1] + (ROUND_IDS[0],)],
    ids=["nine questions", "a repeated question"],
)
def test_c2_a_round_has_ten_different_questions(
    question_ids: tuple[uuid.UUID, ...],
) -> None:
    with pytest.raises(ValidationError) as error:
        make_challenge(question_ids=question_ids)

    assert error.value.code == "MINIGAME_ROUND_INVALID"


def test_c3_a_challenge_expires_48_hours_after_it_is_sent() -> None:
    challenge = make_challenge()

    assert timedelta(hours=48) == CHALLENGE_TTL
    assert challenge.expires_at == CREATED_AT + CHALLENGE_TTL
    assert not challenge.is_expired(CREATED_AT + CHALLENGE_TTL - timedelta(seconds=1))
    assert challenge.is_expired(CREATED_AT + CHALLENGE_TTL)


def test_c3_a_challenge_both_have_played_never_expires() -> None:
    challenge = _played(_played(make_challenge(), CHALLENGER_ID, 5), OPPONENT_ID, 6)

    assert not challenge.is_expired(CREATED_AT + CHALLENGE_TTL * 10)


# --- Playing --------------------------------------------------------------------


def test_c2_starting_records_when_the_round_began() -> None:
    at = CREATED_AT + timedelta(minutes=3)

    challenge = make_challenge().start(OPPONENT_ID, at=at, untimed=False)

    play = challenge.play_of(OPPONENT_ID)
    assert play is not None
    assert play.started_at == at
    assert not play.untimed
    assert not play.finished


def test_c2_asking_for_the_round_again_keeps_the_first_start() -> None:
    # Reloading the round must not give the player a new minute.
    first = make_challenge().start(OPPONENT_ID, at=CREATED_AT, untimed=False)

    again = first.start(
        OPPONENT_ID, at=CREATED_AT + timedelta(seconds=40), untimed=True
    )

    assert again.play_of(OPPONENT_ID) == first.play_of(OPPONENT_ID)


def test_c2_someone_outside_the_challenge_does_not_see_it() -> None:
    with pytest.raises(NotFoundError) as error:
        make_challenge().start(STRANGER_ID, at=CREATED_AT, untimed=False)

    assert error.value.code == MINIGAME_CHALLENGE_NOT_FOUND


def test_c3_an_expired_challenge_cannot_be_started() -> None:
    with pytest.raises(ConflictError) as error:
        make_challenge().start(
            OPPONENT_ID, at=CREATED_AT + CHALLENGE_TTL, untimed=False
        )

    assert error.value.code == MINIGAME_CHALLENGE_EXPIRED


def test_c2_the_server_scores_the_answers() -> None:
    challenge = _played(make_challenge(), OPPONENT_ID, 7)

    play = challenge.play_of(OPPONENT_ID)
    assert play is not None
    assert play.finished
    assert play.score == 7
    assert not play.timed_out


def test_c2_an_unanswered_question_counts_as_wrong() -> None:
    started = make_challenge().start(OPPONENT_ID, at=CREATED_AT, untimed=False)

    finished = started.finish(
        OPPONENT_ID,
        (CORRECT_OPTION, None) * (ROUND_SIZE // 2),
        round_questions(),
        at=CREATED_AT + timedelta(seconds=60),
    )

    assert _score(finished, OPPONENT_ID) == ROUND_SIZE // 2


@pytest.mark.parametrize(
    "answers",
    [
        ALL_RIGHT[:-1],
        ALL_RIGHT + (CORRECT_OPTION,),
        (4,) + ALL_RIGHT[1:],
        (-1,) + ALL_RIGHT[1:],
    ],
    ids=["nine", "eleven", "option 4", "option -1"],
)
def test_c2_the_answers_are_one_per_question_and_one_of_the_options(
    answers: tuple[int | None, ...],
) -> None:
    started = make_challenge().start(OPPONENT_ID, at=CREATED_AT, untimed=False)

    with pytest.raises(ValidationError) as error:
        started.finish(OPPONENT_ID, answers, round_questions(), at=CREATED_AT)

    assert error.value.code == MINIGAME_ANSWERS_INVALID


def test_c2_the_answers_need_a_round_started_first() -> None:
    with pytest.raises(ConflictError) as error:
        make_challenge().finish(
            OPPONENT_ID, ALL_RIGHT, round_questions(), at=CREATED_AT
        )

    assert error.value.code == MINIGAME_NOT_STARTED


def test_c2_a_player_plays_a_challenge_only_once() -> None:
    challenge = _played(make_challenge(), OPPONENT_ID, 3)

    with pytest.raises(ConflictError) as start_error:
        challenge.start(OPPONENT_ID, at=CREATED_AT, untimed=False)
    with pytest.raises(ConflictError) as finish_error:
        challenge.finish(OPPONENT_ID, ALL_RIGHT, round_questions(), at=CREATED_AT)

    assert start_error.value.code == MINIGAME_ALREADY_PLAYED
    assert finish_error.value.code == MINIGAME_ALREADY_PLAYED


def test_c2_answers_within_the_minute_and_the_grace_count() -> None:
    started = make_challenge().start(OPPONENT_ID, at=CREATED_AT, untimed=False)

    finished = started.finish(
        OPPONENT_ID,
        ALL_RIGHT,
        round_questions(),
        at=CREATED_AT + TIME_LIMIT + TIME_GRACE,
    )

    assert _score(finished, OPPONENT_ID) == ROUND_SIZE


def test_c2_answers_after_the_time_score_zero() -> None:
    started = make_challenge().start(OPPONENT_ID, at=CREATED_AT, untimed=False)
    late = CREATED_AT + TIME_LIMIT + TIME_GRACE + timedelta(seconds=1)

    finished = started.finish(OPPONENT_ID, ALL_RIGHT, round_questions(), at=late)

    play = finished.play_of(OPPONENT_ID)
    assert play is not None
    assert play.score == 0
    assert play.timed_out


def test_c6_without_time_limit_late_answers_still_count() -> None:
    # WCAG 2.2.1: the player can choose to play without the minute.
    started = make_challenge().start(OPPONENT_ID, at=CREATED_AT, untimed=True)

    finished = started.finish(
        OPPONENT_ID, ALL_RIGHT, round_questions(), at=CREATED_AT + timedelta(hours=1)
    )

    play = finished.play_of(OPPONENT_ID)
    assert play is not None
    assert play.untimed
    assert play.score == ROUND_SIZE
    assert not play.timed_out


def test_c3_a_round_started_before_the_expiry_can_be_finished_after_it() -> None:
    at = CREATED_AT + CHALLENGE_TTL - timedelta(seconds=10)
    started = make_challenge().start(OPPONENT_ID, at=at, untimed=False)

    finished = started.finish(
        OPPONENT_ID, ALL_RIGHT, round_questions(), at=at + timedelta(seconds=30)
    )

    assert _score(finished, OPPONENT_ID) == ROUND_SIZE


# --- Result ---------------------------------------------------------------------


def test_c3_there_is_no_result_until_both_have_played() -> None:
    challenge = _played(make_challenge(), CHALLENGER_ID, 8)

    assert not challenge.is_complete
    assert challenge.result() is None


def test_c3_the_higher_score_wins() -> None:
    challenge = _played(_played(make_challenge(), CHALLENGER_ID, 4), OPPONENT_ID, 9)

    result = challenge.result()

    assert challenge.is_complete
    assert result is not None
    assert result.scores == {CHALLENGER_ID: 4, OPPONENT_ID: 9}
    assert result.winner_id == OPPONENT_ID
    assert not result.is_draw


def test_c3_the_same_score_is_a_draw() -> None:
    challenge = _played(_played(make_challenge(), CHALLENGER_ID, 6), OPPONENT_ID, 6)

    result = challenge.result()

    assert result is not None
    assert result.winner_id is None
    assert result.is_draw
