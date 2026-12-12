"""MinigameService: challenges, rounds, scores and achievements (TG-97)."""

import random
import uuid
from datetime import datetime, timedelta

import pytest

from app.application.minigame.minigame_service import (
    MINIGAME_CHALLENGE_SENT,
    MINIGAME_NO_CONVERSATION,
    MINIGAME_PLAYED,
    MINIGAME_RECORD_BEATEN,
    MINIGAME_WON,
    ChallengeStatus,
    MinigameService,
)
from app.application.shared.error_codes import RATE_LIMITED
from app.application.shared.errors import ExternalServiceError, RateLimitedError
from app.domain.minigame.models import (
    CHALLENGE_TTL,
    MINIGAME_ALREADY_PLAYED,
    MINIGAME_CANNOT_CHALLENGE_SELF,
    MINIGAME_CHALLENGE_EXPIRED,
    MINIGAME_CHALLENGE_NOT_FOUND,
    ROUND_SIZE,
    TIME_LIMIT,
    Challenge,
    MinigameTopic,
    Play,
)
from app.domain.shared.errors import BusinessRuleViolation, ConflictError, NotFoundError
from app.domain.shared.language import Language
from tests.factories.minigame import (
    CHALLENGER_ID,
    CORRECT_OPTION,
    CREATED_AT,
    OPPONENT_ID,
    make_question,
    question_id,
)
from tests.fakes.activity_log import FakeActivityLog
from tests.fakes.minigame import (
    FakeChallengeAudience,
    FakeQuestionBank,
    InMemoryChallengeRepository,
    RecordingAnnouncer,
)
from tests.fakes.posts import FakeRateLimiter

STRANGER_ID = question_id(999)
WRONG = (CORRECT_OPTION + 1) % 4
TOPICS = list(MinigameTopic)
# Twelve questions, four per topic; option 1 is always right.
BANK = FakeQuestionBank(
    make_question(question_id(n), topic=TOPICS[n % 3]) for n in range(1, 13)
)


def _answers(right: int) -> list[int | None]:
    answers: list[int | None] = [CORRECT_OPTION] * right
    return answers + [WRONG] * (ROUND_SIZE - right)


class Clock:
    def __init__(self) -> None:
        self.now = CREATED_AT

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def repo() -> InMemoryChallengeRepository:
    return InMemoryChallengeRepository()


@pytest.fixture
def log() -> FakeActivityLog:
    return FakeActivityLog()


@pytest.fixture
def announcer() -> RecordingAnnouncer:
    return RecordingAnnouncer()


@pytest.fixture
def service(
    clock: Clock,
    repo: InMemoryChallengeRepository,
    log: FakeActivityLog,
    announcer: RecordingAnnouncer,
) -> MinigameService:
    ids = iter(uuid.UUID(int=n) for n in range(1, 100))
    return MinigameService(
        BANK,
        repo,
        FakeChallengeAudience((CHALLENGER_ID, OPPONENT_ID)),
        log,
        announcer=announcer,
        clock=clock,
        rng=random.Random(7),
        new_id=lambda: next(ids),
    )


async def _play(
    service: MinigameService, user_id: uuid.UUID, challenge_id: uuid.UUID, right: int
) -> None:
    await service.start(user_id, challenge_id, language=Language.CA, untimed=False)
    await service.answer(user_id, challenge_id, _answers(right))


# --- Challenge ------------------------------------------------------------------


async def test_c1_a_challenge_gets_a_round_of_the_bank_and_is_stored(
    service: MinigameService, repo: InMemoryChallengeRepository
) -> None:
    view = await service.challenge(CHALLENGER_ID, OPPONENT_ID)

    challenge = view.challenge
    assert challenge.challenger_id == CHALLENGER_ID
    assert challenge.opponent_id == OPPONENT_ID
    assert challenge.created_at == CREATED_AT
    assert len(set(challenge.question_ids)) == ROUND_SIZE
    assert set(challenge.question_ids) <= set(BANK.questions)
    assert view.status == ChallengeStatus.TO_PLAY
    assert repo.challenges == {challenge.id: challenge}


async def test_c5_sending_a_challenge_is_reported_to_the_achievements(
    service: MinigameService, log: FakeActivityLog
) -> None:
    await service.challenge(CHALLENGER_ID, OPPONENT_ID)
    await service.challenge(CHALLENGER_ID, OPPONENT_ID)

    assert log.records == [
        (CHALLENGER_ID, MINIGAME_CHALLENGE_SENT, 1),
        (CHALLENGER_ID, MINIGAME_CHALLENGE_SENT, 2),
    ]


async def test_c1_nobody_challenges_themselves(service: MinigameService) -> None:
    with pytest.raises(BusinessRuleViolation) as error:
        await service.challenge(CHALLENGER_ID, CHALLENGER_ID)

    assert error.value.code == MINIGAME_CANNOT_CHALLENGE_SELF


async def test_c1_only_users_with_a_conversation_challenge_each_other(
    service: MinigameService, repo: InMemoryChallengeRepository, log: FakeActivityLog
) -> None:
    with pytest.raises(BusinessRuleViolation) as error:
        await service.challenge(CHALLENGER_ID, STRANGER_ID)

    assert error.value.code == MINIGAME_NO_CONVERSATION
    assert repo.challenges == {}
    assert log.records == []


# --- Seeing a challenge ---------------------------------------------------------


async def test_someone_outside_the_challenge_does_not_see_it(
    service: MinigameService,
) -> None:
    view = await service.challenge(CHALLENGER_ID, OPPONENT_ID)

    with pytest.raises(NotFoundError) as error:
        await service.get(STRANGER_ID, view.challenge.id)
    with pytest.raises(NotFoundError) as missing:
        await service.get(CHALLENGER_ID, uuid.UUID(int=0))

    assert error.value.code == MINIGAME_CHALLENGE_NOT_FOUND
    assert missing.value.code == MINIGAME_CHALLENGE_NOT_FOUND


async def test_c3_each_player_sees_where_the_challenge_stands(
    service: MinigameService, clock: Clock
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id

    await _play(service, CHALLENGER_ID, challenge_id, 6)
    challenger = await service.get(CHALLENGER_ID, challenge_id)
    opponent = await service.get(OPPONENT_ID, challenge_id)

    assert challenger.status == ChallengeStatus.WAITING
    assert challenger.my_play is not None and challenger.my_play.score == 6
    assert challenger.result is None
    assert opponent.status == ChallengeStatus.TO_PLAY
    assert opponent.my_play is None

    await _play(service, OPPONENT_ID, challenge_id, 8)
    done = await service.get(CHALLENGER_ID, challenge_id)

    assert done.status == ChallengeStatus.COMPLETE
    assert done.result is not None
    assert done.result.winner_id == OPPONENT_ID


async def test_c3_a_challenge_not_played_in_48_hours_is_expired(
    service: MinigameService, clock: Clock
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    clock.now = CREATED_AT + CHALLENGE_TTL

    view = await service.get(OPPONENT_ID, challenge_id)

    assert view.status == ChallengeStatus.EXPIRED
    with pytest.raises(ConflictError) as error:
        await service.start(
            OPPONENT_ID, challenge_id, language=Language.CA, untimed=False
        )
    assert error.value.code == MINIGAME_CHALLENGE_EXPIRED


# --- Round ----------------------------------------------------------------------


async def test_c2_c6_the_round_comes_in_the_language_of_the_user_without_answers(
    service: MinigameService, clock: Clock
) -> None:
    challenge = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge
    clock.now = CREATED_AT + timedelta(minutes=5)

    round_ = await service.start(
        OPPONENT_ID, challenge.id, language=Language.ES, untimed=False
    )

    assert round_.challenge_id == challenge.id
    assert round_.language == Language.ES
    assert [q.statement for q in round_.questions] == [
        BANK.questions[qid].in_language(Language.ES).statement
        for qid in challenge.question_ids
    ]
    assert round_.questions[0].options == (
        BANK.questions[challenge.question_ids[0]].in_language(Language.ES).options
    )
    assert round_.started_at == clock.now
    assert round_.deadline == clock.now + TIME_LIMIT


async def test_c2_asking_for_the_round_again_keeps_the_same_start(
    service: MinigameService, clock: Clock
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    first = await service.start(
        OPPONENT_ID, challenge_id, language=Language.CA, untimed=False
    )
    clock.now = CREATED_AT + timedelta(seconds=45)

    again = await service.start(
        OPPONENT_ID, challenge_id, language=Language.EN, untimed=True
    )

    assert again.started_at == first.started_at
    assert not again.untimed
    assert again.language == Language.EN


async def test_c2_the_round_says_the_seconds_left_by_the_server_clock(
    service: MinigameService, clock: Clock
) -> None:
    # Review of PR #285: the app counts down from these seconds, not from the clock
    # of the phone, which may be wrong.
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    first = await service.start(
        OPPONENT_ID, challenge_id, language=Language.CA, untimed=False
    )
    clock.now = CREATED_AT + timedelta(seconds=45)
    again = await service.start(
        OPPONENT_ID, challenge_id, language=Language.CA, untimed=False
    )
    clock.now = CREATED_AT + timedelta(seconds=90)
    late = await service.start(
        OPPONENT_ID, challenge_id, language=Language.CA, untimed=False
    )

    assert first.seconds_left == 60
    assert again.seconds_left == 15
    assert late.seconds_left == 0


async def test_c2_a_round_started_at_once_by_two_requests_keeps_the_first(
    service: MinigameService, repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    # Another request stored the play between the read and the write.
    other = Play(user_id=OPPONENT_ID, started_at=CREATED_AT, untimed=True)
    real_get = repo.get

    async def get_before_the_other(challenge_id: uuid.UUID) -> Challenge | None:
        challenge = await real_get(challenge_id)
        await repo.start_play(challenge_id, other)
        return challenge

    repo.get = get_before_the_other  # type: ignore[method-assign]
    clock.now = CREATED_AT + timedelta(seconds=10)

    round_ = await service.start(
        OPPONENT_ID, challenge_id, language=Language.CA, untimed=False
    )

    assert round_.started_at == CREATED_AT
    assert round_.untimed


async def test_c6_without_time_limit_the_round_has_no_deadline(
    service: MinigameService,
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id

    round_ = await service.start(
        OPPONENT_ID, challenge_id, language=Language.CA, untimed=True
    )

    assert round_.untimed
    assert round_.deadline is None
    assert round_.seconds_left is None


# --- Answers --------------------------------------------------------------------


async def test_c2_the_server_scores_and_gives_the_right_answers(
    service: MinigameService, clock: Clock
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await service.start(OPPONENT_ID, challenge_id, language=Language.CA, untimed=False)
    clock.now = CREATED_AT + timedelta(seconds=40)

    outcome = await service.answer(OPPONENT_ID, challenge_id, _answers(7))

    assert outcome.play.score == 7
    assert not outcome.play.timed_out
    assert outcome.correct_options == (CORRECT_OPTION,) * ROUND_SIZE
    assert outcome.best_score == 7
    assert not outcome.record_beaten
    assert outcome.result is None


async def test_c4_c5_the_first_play_sets_the_record_and_is_reported(
    service: MinigameService, log: FakeActivityLog
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    log.records.clear()

    await _play(service, OPPONENT_ID, challenge_id, 5)

    assert log.records == [(OPPONENT_ID, MINIGAME_PLAYED, 1)]
    assert await service.best_score(OPPONENT_ID) == 5


async def test_c4_c5_a_higher_score_beats_the_record(
    service: MinigameService, log: FakeActivityLog
) -> None:
    first = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    second = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(service, OPPONENT_ID, first, 5)
    log.records.clear()

    await service.start(OPPONENT_ID, second, language=Language.CA, untimed=False)
    outcome = await service.answer(OPPONENT_ID, second, _answers(9))

    assert outcome.record_beaten
    assert outcome.best_score == 9
    assert log.records == [
        (OPPONENT_ID, MINIGAME_PLAYED, 2),
        (OPPONENT_ID, MINIGAME_RECORD_BEATEN, 1),
    ]


async def test_c3_c5_when_both_have_played_the_winner_is_reported(
    service: MinigameService, log: FakeActivityLog
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(service, CHALLENGER_ID, challenge_id, 9)
    log.records.clear()

    await service.start(OPPONENT_ID, challenge_id, language=Language.CA, untimed=False)
    outcome = await service.answer(OPPONENT_ID, challenge_id, _answers(4))

    assert outcome.result is not None
    assert outcome.result.scores == {CHALLENGER_ID: 9, OPPONENT_ID: 4}
    assert outcome.result.winner_id == CHALLENGER_ID
    assert (CHALLENGER_ID, MINIGAME_WON, 1) in log.records


async def test_c3_a_draw_has_no_winner_to_report(
    service: MinigameService, log: FakeActivityLog
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(service, CHALLENGER_ID, challenge_id, 6)

    await _play(service, OPPONENT_ID, challenge_id, 6)

    assert not any(activity == MINIGAME_WON for _, activity, _ in log.records)


async def test_c2_answers_sent_twice_at_once_count_once(
    service: MinigameService, repo: InMemoryChallengeRepository, log: FakeActivityLog
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await service.start(OPPONENT_ID, challenge_id, language=Language.CA, untimed=False)

    async def finished_by_another_request(*_: object, **__: object) -> None:
        return None

    repo.finish_play = finished_by_another_request  # type: ignore[method-assign]
    log.records.clear()

    with pytest.raises(ConflictError) as error:
        await service.answer(OPPONENT_ID, challenge_id, _answers(3))

    assert error.value.code == MINIGAME_ALREADY_PLAYED
    assert log.records == []


async def test_c4_without_plays_there_is_no_record(service: MinigameService) -> None:
    assert await service.best_score(OPPONENT_ID) is None


# --- Messages in the direct chat (TG-97, PR 2) -----------------------------------


async def test_c1_a_new_challenge_is_posted_in_the_conversation(
    service: MinigameService, announcer: RecordingAnnouncer
) -> None:
    view = await service.challenge(CHALLENGER_ID, OPPONENT_ID)

    assert announcer.sent == [view.challenge]


async def test_c1_a_refused_challenge_is_not_posted(
    service: MinigameService, announcer: RecordingAnnouncer
) -> None:
    with pytest.raises(BusinessRuleViolation):
        await service.challenge(CHALLENGER_ID, STRANGER_ID)

    assert announcer.sent == []


async def test_c3_the_result_is_posted_when_both_have_played_by_the_last_one(
    service: MinigameService, announcer: RecordingAnnouncer, clock: Clock
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(service, OPPONENT_ID, challenge_id, 5)

    assert announcer.results == []

    clock.now = CREATED_AT + timedelta(minutes=10)
    await _play(service, CHALLENGER_ID, challenge_id, 8)

    [(challenge, sender_id)] = announcer.results
    assert sender_id == CHALLENGER_ID
    assert challenge.is_complete
    assert challenge.id == challenge_id


# --- A message that cannot be posted (review of PR #279) -------------------------


def _with_announcer(
    announcer: RecordingAnnouncer,
    repo: InMemoryChallengeRepository,
    log: FakeActivityLog,
    clock: Clock,
) -> MinigameService:
    return MinigameService(
        BANK,
        repo,
        FakeChallengeAudience((CHALLENGER_ID, OPPONENT_ID)),
        log,
        announcer=announcer,
        clock=clock,
        rng=random.Random(7),
    )


async def test_c1_a_challenge_is_created_once_even_if_the_chat_is_down(
    repo: InMemoryChallengeRepository,
    log: FakeActivityLog,
    clock: Clock,
    caplog: pytest.LogCaptureFixture,
) -> None:
    down = _with_announcer(RecordingAnnouncer(fails=True), repo, log, clock)

    view = await down.challenge(CHALLENGER_ID, OPPONENT_ID)

    assert await repo.get(view.challenge.id) == view.challenge
    assert "it is done again later" in caplog.text


async def test_c3_a_play_is_scored_even_if_the_result_cannot_be_posted(
    repo: InMemoryChallengeRepository, log: FakeActivityLog, clock: Clock
) -> None:
    down = _with_announcer(RecordingAnnouncer(fails=True), repo, log, clock)
    challenge_id = (await down.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(down, OPPONENT_ID, challenge_id, 5)
    await down.start(CHALLENGER_ID, challenge_id, language=Language.CA, untimed=False)

    outcome = await down.answer(CHALLENGER_ID, challenge_id, _answers(8))

    assert outcome.result is not None


async def test_c1_c3_reading_the_challenge_posts_the_messages_that_were_missing(
    repo: InMemoryChallengeRepository, log: FakeActivityLog, clock: Clock
) -> None:
    down = _with_announcer(RecordingAnnouncer(fails=True), repo, log, clock)
    challenge_id = (await down.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(down, OPPONENT_ID, challenge_id, 5)
    clock.now = CREATED_AT + timedelta(minutes=10)
    await _play(down, CHALLENGER_ID, challenge_id, 8)
    back = RecordingAnnouncer()

    await _with_announcer(back, repo, log, clock).get(OPPONENT_ID, challenge_id)

    assert [challenge.id for challenge in back.sent] == [challenge_id]
    [(challenge, sender_id)] = back.results
    assert (challenge.id, sender_id) == (challenge_id, CHALLENGER_ID)


async def test_c1_an_expired_challenge_is_not_posted_late(
    repo: InMemoryChallengeRepository, log: FakeActivityLog, clock: Clock
) -> None:
    down = _with_announcer(RecordingAnnouncer(fails=True), repo, log, clock)
    challenge_id = (await down.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    clock.now = CREATED_AT + CHALLENGE_TTL
    back = RecordingAnnouncer()

    await _with_announcer(back, repo, log, clock).get(OPPONENT_ID, challenge_id)

    assert back.sent == []
    assert back.results == []


# --- Steps after storing (review of PR #279) -------------------------------------


async def test_c1_a_challenge_is_created_once_even_if_the_activity_fails(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    down = _with_announcer(
        RecordingAnnouncer(),
        repo,
        FakeActivityLog(ExternalServiceError("DATABASE_UNAVAILABLE")),
        clock,
    )

    view = await down.challenge(CHALLENGER_ID, OPPONENT_ID)

    assert list(repo.challenges) == [view.challenge.id]


async def test_c2_a_play_is_answered_even_if_the_activity_fails(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    down = _with_announcer(
        RecordingAnnouncer(),
        repo,
        FakeActivityLog(ExternalServiceError("DATABASE_UNAVAILABLE")),
        clock,
    )
    challenge_id = (await down.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await down.start(OPPONENT_ID, challenge_id, language=Language.CA, untimed=False)

    outcome = await down.answer(OPPONENT_ID, challenge_id, _answers(6))

    assert outcome.play.score == 6
    assert outcome.best_score == 6


async def test_c4_the_record_comes_from_where_the_play_is_stored(
    service: MinigameService, repo: InMemoryChallengeRepository, log: FakeActivityLog
) -> None:
    # Another play of the same player was stored in between: the service does not
    # compare with a record it read before.
    first = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    second = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(service, OPPONENT_ID, first, 5)
    await service.start(OPPONENT_ID, second, language=Language.CA, untimed=False)
    real_finish = repo.finish_play

    async def finish_with_a_play_in_between(*args: object, **kwargs: object) -> object:
        repo.finish_play = real_finish  # type: ignore[method-assign]
        third = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
        await _play(service, OPPONENT_ID, third, 9)
        return await real_finish(*args, **kwargs)  # type: ignore[arg-type]

    repo.finish_play = finish_with_a_play_in_between  # type: ignore[assignment]

    outcome = await service.answer(OPPONENT_ID, second, _answers(7))

    assert not outcome.record_beaten
    assert outcome.best_score == 9


# --- Achievements brought up to date and challenge limit (review of PR #279) -----


async def test_c5_reading_a_challenge_brings_the_lost_achievements_up_to_date(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    log = FakeActivityLog(ExternalServiceError("DATABASE_UNAVAILABLE"))
    down = _with_announcer(RecordingAnnouncer(), repo, log, clock)
    challenge_id = (await down.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    await _play(down, CHALLENGER_ID, challenge_id, 4)
    await _play(down, OPPONENT_ID, challenge_id, 7)
    log.error = None

    await down.get(OPPONENT_ID, challenge_id)
    await down.get(CHALLENGER_ID, challenge_id)

    assert (OPPONENT_ID, MINIGAME_PLAYED, 1) in log.records
    assert (OPPONENT_ID, MINIGAME_WON, 1) in log.records
    assert (CHALLENGER_ID, MINIGAME_PLAYED, 1) in log.records
    assert (CHALLENGER_ID, MINIGAME_CHALLENGE_SENT, 1) in log.records
    # A total of zero unlocks nothing: it is not reported.
    assert all(value > 0 for _, _, value in log.records)


async def test_c5_reading_a_challenge_does_not_fail_if_the_achievements_are_down(
    service: MinigameService, log: FakeActivityLog
) -> None:
    challenge_id = (await service.challenge(CHALLENGER_ID, OPPONENT_ID)).challenge.id
    log.error = ExternalServiceError("DATABASE_UNAVAILABLE")

    view = await service.get(OPPONENT_ID, challenge_id)

    assert view.status == ChallengeStatus.TO_PLAY


def _limited(
    repo: InMemoryChallengeRepository, clock: Clock, limiter: FakeRateLimiter
) -> MinigameService:
    return MinigameService(
        BANK,
        repo,
        FakeChallengeAudience((CHALLENGER_ID, OPPONENT_ID)),
        FakeActivityLog(),
        announcer=RecordingAnnouncer(),
        clock=clock,
        rng=random.Random(7),
        limiter=limiter,
    )


async def test_c1_too_many_challenges_in_a_row_are_refused(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    limiter = FakeRateLimiter(allowed=False)

    with pytest.raises(RateLimitedError) as error:
        await _limited(repo, clock, limiter).challenge(CHALLENGER_ID, OPPONENT_ID)

    assert error.value.code == RATE_LIMITED
    assert limiter.hits == [CHALLENGER_ID]
    assert repo.challenges == {}


async def test_c1_a_challenge_counts_for_the_limit_of_its_challenger(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    limiter = FakeRateLimiter()

    view = await _limited(repo, clock, limiter).challenge(CHALLENGER_ID, OPPONENT_ID)

    assert limiter.hits == [CHALLENGER_ID]
    assert list(repo.challenges) == [view.challenge.id]


async def test_c1_a_challenge_to_someone_unreachable_does_not_count(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    limiter = FakeRateLimiter()

    with pytest.raises(BusinessRuleViolation):
        await _limited(repo, clock, limiter).challenge(CHALLENGER_ID, STRANGER_ID)

    assert limiter.hits == []


async def test_c1_a_challenge_is_created_if_the_limit_counter_is_down(
    repo: InMemoryChallengeRepository, clock: Clock
) -> None:
    limiter = FakeRateLimiter(fails=True)

    view = await _limited(repo, clock, limiter).challenge(CHALLENGER_ID, OPPONENT_ID)

    assert list(repo.challenges) == [view.challenge.id]
