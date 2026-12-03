"""Reminder rules of the domain (TG-75, tasca #771): which lead time is sent
for an event and which ones a user wants."""

import uuid
from datetime import UTC, datetime, timedelta

from hypothesis import given
from hypothesis import strategies as st

from app.domain.notifications.models import (
    LeadTime,
    NotificationCategory,
    NotificationPreference,
)
from app.domain.notifications.reminders import (
    LeadTimeDecision,
    ReminderCandidate,
    reminder_lead_times,
    select_lead_time,
)
from app.domain.shared.language import Language

DELTAS = {
    LeadTime.ONE_HOUR: timedelta(hours=1),
    LeadTime.ONE_DAY: timedelta(days=1),
    LeadTime.SEVEN_DAYS: timedelta(days=7),
}
STARTS_AT = datetime(2026, 12, 20, 22, 0, tzinfo=UTC)
ALL = list(LeadTime)
NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def _decide(
    before: timedelta,
    lead_times: list[LeadTime] | None = None,
    recorded: set[LeadTime] | None = None,
) -> LeadTimeDecision:
    return select_lead_time(
        STARTS_AT,
        ALL if lead_times is None else lead_times,
        STARTS_AT - before,
        set() if recorded is None else recorded,
    )


# --- select_lead_time: examples ---


def test_tg75_nothing_arrived_yet_sends_nothing() -> None:
    decision = _decide(timedelta(days=8))

    assert decision.send is None
    assert decision.skip == ()


def test_tg75_a_lead_time_arrives_exactly_at_its_delta() -> None:
    assert _decide(timedelta(days=7)).send == LeadTime.SEVEN_DAYS
    assert _decide(timedelta(days=1)).send == LeadTime.ONE_DAY
    assert _decide(timedelta(hours=1)).send == LeadTime.ONE_HOUR


def test_tg75_one_second_before_its_delta_it_has_not_arrived() -> None:
    assert _decide(timedelta(days=7, seconds=1)).send is None
    assert _decide(timedelta(hours=1, seconds=1), [LeadTime.ONE_HOUR]).send is None


def test_tg75_an_event_that_started_sends_nothing() -> None:
    for elapsed in (timedelta(0), timedelta(minutes=5), timedelta(days=3)):
        decision = select_lead_time(STARTS_AT, ALL, STARTS_AT + elapsed, set())

        assert decision.send is None
        assert decision.skip == ()


def test_tg75_the_last_second_before_the_event_still_sends() -> None:
    decision = _decide(timedelta(seconds=1))

    assert decision.send == LeadTime.ONE_HOUR


def test_tg75_the_closest_arrived_lead_time_is_sent_and_the_farther_skipped() -> None:
    decision = _decide(timedelta(minutes=30))

    assert decision.send == LeadTime.ONE_HOUR
    assert decision.skip == (LeadTime.SEVEN_DAYS, LeadTime.ONE_DAY)


def test_tg75_skip_goes_from_the_farthest_to_the_nearest() -> None:
    decision = _decide(timedelta(hours=12))

    assert decision.send == LeadTime.ONE_DAY
    assert decision.skip == (LeadTime.SEVEN_DAYS,)


def test_tg75_only_the_requested_lead_times_are_considered() -> None:
    decision = _decide(timedelta(minutes=30), [LeadTime.ONE_DAY])

    assert decision.send == LeadTime.ONE_DAY
    assert decision.skip == ()


def test_tg75_a_recorded_closest_lead_time_sends_nothing_and_skips_the_farther() -> (
    None
):
    decision = _decide(timedelta(minutes=30), recorded={LeadTime.ONE_HOUR})

    assert decision.send is None
    assert decision.skip == (LeadTime.SEVEN_DAYS, LeadTime.ONE_DAY)


def test_tg75_recorded_lead_times_are_neither_sent_nor_skipped() -> None:
    decision = _decide(timedelta(minutes=30), recorded={LeadTime.SEVEN_DAYS})

    assert decision.send == LeadTime.ONE_HOUR
    assert decision.skip == (LeadTime.ONE_DAY,)


def test_tg75_everything_recorded_sends_and_skips_nothing() -> None:
    decision = _decide(timedelta(minutes=30), recorded=set(ALL))

    assert decision.send is None
    assert decision.skip == ()


def test_tg75_a_recorded_farther_lead_time_does_not_block_a_nearer_one() -> None:
    decision = _decide(timedelta(hours=12), recorded={LeadTime.SEVEN_DAYS})

    assert decision.send == LeadTime.ONE_DAY
    assert decision.skip == ()


def test_tg75_no_lead_times_means_nothing_to_send() -> None:
    decision = _decide(timedelta(hours=12), [])

    assert decision.send is None
    assert decision.skip == ()


def test_tg75_duplicated_lead_times_do_not_duplicate_the_skip() -> None:
    decision = _decide(timedelta(minutes=30), ALL + ALL)

    assert decision.send == LeadTime.ONE_HOUR
    assert decision.skip == (LeadTime.SEVEN_DAYS, LeadTime.ONE_DAY)


def test_tg75_the_decision_compares_by_value() -> None:
    decision = _decide(timedelta(hours=12))

    assert decision == LeadTimeDecision(
        send=LeadTime.ONE_DAY, skip=(LeadTime.SEVEN_DAYS,)
    )
    assert decision != LeadTimeDecision(send=None, skip=())


# --- select_lead_time: properties ---


_lead_time_sets = st.sets(st.sampled_from(ALL))
_offsets = st.integers(min_value=-3 * 86400, max_value=10 * 86400)


@given(lead_times=_lead_time_sets, recorded=_lead_time_sets, offset=_offsets)
def test_tg75_property_decision_invariants(
    lead_times: set[LeadTime], recorded: set[LeadTime], offset: int
) -> None:
    now = STARTS_AT - timedelta(seconds=offset)
    decision = select_lead_time(STARTS_AT, lead_times, now, recorded)
    arrived = {lt for lt in lead_times if STARTS_AT - DELTAS[lt] <= now < STARTS_AT}
    pending = arrived - recorded

    assert decision.send not in recorded
    assert decision.send not in decision.skip
    assert not set(decision.skip) & recorded
    assert set(decision.skip) <= pending
    assert len(set(decision.skip)) == len(decision.skip)
    deltas = [DELTAS[lt] for lt in decision.skip]
    assert deltas == sorted(deltas, reverse=True)
    if decision.send is not None:
        assert decision.send in pending
        assert DELTAS[decision.send] == min(DELTAS[lt] for lt in pending)
        assert set(decision.skip) == pending - {decision.send}


@given(lead_times=_lead_time_sets, recorded=_lead_time_sets, offset=_offsets)
def test_tg75_property_closest_arrived_decides_between_send_and_skip(
    lead_times: set[LeadTime], recorded: set[LeadTime], offset: int
) -> None:
    now = STARTS_AT - timedelta(seconds=offset)
    decision = select_lead_time(STARTS_AT, lead_times, now, recorded)
    arrived = {lt for lt in lead_times if STARTS_AT - DELTAS[lt] <= now < STARTS_AT}
    pending = arrived - recorded

    if not arrived:
        assert decision.send is None
        assert decision.skip == ()
    elif min(arrived, key=lambda lt: DELTAS[lt]) in recorded:
        assert decision.send is None
        assert set(decision.skip) == pending
    else:
        assert decision.send == min(pending, key=lambda lt: DELTAS[lt])


@given(
    lead_times=_lead_time_sets,
    recorded=_lead_time_sets,
    elapsed=st.integers(min_value=0, max_value=30 * 86400),
)
def test_tg75_property_a_started_event_never_sends_nor_skips(
    lead_times: set[LeadTime], recorded: set[LeadTime], elapsed: int
) -> None:
    now = STARTS_AT + timedelta(seconds=elapsed)

    decision = select_lead_time(STARTS_AT, lead_times, now, recorded)

    assert decision.send is None
    assert decision.skip == ()


# --- reminder_lead_times ---

USER_ID = uuid.uuid7()


def _preference(
    categories: list[NotificationCategory], lead_times: list[LeadTime]
) -> NotificationPreference:
    return NotificationPreference.create(
        user_id=USER_ID,
        categories=categories,
        lead_times=lead_times,
        location=None,
        radius_km=None,
        now=NOW,
    )


def _candidate(
    preference: NotificationPreference | None, *, subscribed: bool = False
) -> ReminderCandidate:
    return ReminderCandidate(
        user_id=USER_ID,
        language=Language.CA,
        subscribed=subscribed,
        preference=preference,
    )


def test_tg75_without_preference_the_default_is_one_day() -> None:
    assert reminder_lead_times(_candidate(None)) == (LeadTime.ONE_DAY,)
    assert reminder_lead_times(_candidate(None, subscribed=True)) == (LeadTime.ONE_DAY,)


def test_tg75_a_preference_gives_its_lead_times() -> None:
    preference = _preference(
        [NotificationCategory.LUNAR], [LeadTime.SEVEN_DAYS, LeadTime.ONE_HOUR]
    )

    assert reminder_lead_times(_candidate(preference)) == (
        LeadTime.SEVEN_DAYS,
        LeadTime.ONE_HOUR,
    )


def test_tg75_a_subscribed_user_keeps_the_lead_times_of_the_preference() -> None:
    preference = _preference([NotificationCategory.SOLAR], [LeadTime.ONE_HOUR])

    assert reminder_lead_times(_candidate(preference, subscribed=True)) == (
        LeadTime.ONE_HOUR,
    )


def test_tg75_notifications_off_wins_over_a_subscription() -> None:
    off = _preference([], [])

    assert reminder_lead_times(_candidate(off)) == ()
    assert reminder_lead_times(_candidate(off, subscribed=True)) == ()


def test_tg75_a_preference_without_categories_is_off_even_with_lead_times() -> None:
    # The API allows categories=[] with lead_times=[1d]: no categories means off.
    off = _preference([], [LeadTime.ONE_DAY])

    assert reminder_lead_times(_candidate(off)) == ()
    assert reminder_lead_times(_candidate(off, subscribed=True)) == ()


def test_tg75_the_candidate_is_frozen() -> None:
    assert ReminderCandidate.model_config["frozen"] is True
