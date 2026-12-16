"""Wait before retrying an unavailable moderation service (TG-81, task 4/8)."""

from datetime import timedelta

import pytest

from app.domain.moderation.models import retry_delay


@pytest.mark.parametrize(
    ("attempts", "seconds"),
    [(0, 5), (1, 10), (2, 20), (3, 40), (4, 80), (5, 160)],
)
def test_tg81_the_retry_delay_doubles_from_five_seconds(
    attempts: int, seconds: int
) -> None:
    # TG-81 criteri 6: 5 s x 2^intents fallits
    assert retry_delay(attempts) == timedelta(seconds=seconds)


@pytest.mark.parametrize("attempts", [6, 7, 20])
def test_tg81_the_retry_delay_is_capped_at_five_minutes(attempts: int) -> None:
    # TG-81 criteri 6: maxim 5 min entre intents
    assert retry_delay(attempts) == timedelta(minutes=5)


def test_tg81_the_retry_delay_stays_capped_without_overflow() -> None:
    # TG-81 criteri 6: sense limit d'intents, un compte enorme no desborda
    assert retry_delay(10_000) == timedelta(minutes=5)
