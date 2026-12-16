"""Last-write-wins rule of the offline writes (TG-66, tasca 787).

``effective_write_time`` caps the client's time at the server's: a clock set
ahead must not win every conflict. ``is_stale`` says whether a write is older
than the stored state; a tie is applied.
"""

from datetime import UTC, datetime, timedelta, timezone

from hypothesis import given
from hypothesis import strategies as st

from app.domain.shared.last_write_wins import effective_write_time, is_stale

NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
PLUS_TWO = timezone(timedelta(hours=2))

aware_datetimes = st.datetimes(
    min_value=datetime(2000, 1, 1),
    max_value=datetime(2100, 1, 1),
    timezones=st.sampled_from([UTC, PLUS_TWO, timezone(timedelta(hours=-5))]),
)


# --- effective_write_time: exemples --------------------------------------------


def test_tg66_without_a_client_time_the_write_time_is_now() -> None:
    assert effective_write_time(None, NOW) == NOW


def test_tg66_a_client_time_in_the_past_is_kept() -> None:
    client = NOW - timedelta(minutes=5)

    assert effective_write_time(client, NOW) == client


def test_tg66_a_client_time_in_the_future_is_capped_at_now() -> None:
    # Un rellotge avançat no guanya sempre.
    assert effective_write_time(NOW + timedelta(days=1), NOW) == NOW


def test_tg66_a_client_time_equal_to_now_is_now() -> None:
    assert effective_write_time(NOW, NOW) == NOW


def test_tg66_times_in_other_zones_are_compared_as_instants() -> None:
    client = (NOW - timedelta(minutes=1)).astimezone(PLUS_TWO)

    assert effective_write_time(client, NOW) == NOW - timedelta(minutes=1)


# --- effective_write_time: propietats ------------------------------------------


@given(client=st.none() | aware_datetimes, now=aware_datetimes)
def test_tg66_the_write_time_is_never_after_now(
    client: datetime | None, now: datetime
) -> None:
    assert effective_write_time(client, now) <= now


@given(client=aware_datetimes, now=aware_datetimes)
def test_tg66_the_write_time_is_the_client_time_or_now(
    client: datetime, now: datetime
) -> None:
    result = effective_write_time(client, now)

    if client <= now:
        assert result == client
    else:
        assert result == now


@given(now=aware_datetimes)
def test_tg66_without_a_client_time_it_is_always_now(now: datetime) -> None:
    assert effective_write_time(None, now) == now


# --- is_stale ------------------------------------------------------------------


def test_tg66_a_write_older_than_the_stored_state_is_stale() -> None:
    assert is_stale(NOW - timedelta(seconds=1), NOW) is True


def test_tg66_a_write_as_old_as_the_stored_state_is_applied() -> None:
    assert is_stale(NOW, NOW) is False


def test_tg66_a_newer_write_is_applied() -> None:
    assert is_stale(NOW + timedelta(seconds=1), NOW) is False


@given(write=aware_datetimes, stored=aware_datetimes)
def test_tg66_is_stale_follows_the_order_of_instants(
    write: datetime, stored: datetime
) -> None:
    assert is_stale(write, stored) == (write < stored)


@given(first=aware_datetimes, second=aware_datetimes)
def test_tg66_two_writes_are_never_stale_against_each_other(
    first: datetime, second: datetime
) -> None:
    assert not (is_stale(first, second) and is_stale(second, first))


def _apply(
    stored: tuple[datetime, str], write: tuple[datetime, str]
) -> tuple[datetime, str]:
    """What a conditional write leaves stored: the write, unless it is stale."""
    return stored if is_stale(write[0], stored[0]) else write


@given(
    base=aware_datetimes,
    first=aware_datetimes,
    second=aware_datetimes,
)
def test_tg66_the_newest_write_wins_whatever_order_they_arrive_in(
    base: datetime, first: datetime, second: datetime
) -> None:
    # Dues escriptures diferents: l'ordre d'arribada no canvia el resultat.
    stored = (min(base, first, second), "original")
    one, two = (first, "u"), (second, "dos")

    in_order = _apply(_apply(stored, one), two)
    reversed_order = _apply(_apply(stored, two), one)

    if first != second:
        assert in_order == reversed_order
        assert in_order == max(one, two, key=lambda write: write[0])
