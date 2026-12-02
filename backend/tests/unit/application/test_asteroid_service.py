"""AsteroidService: JPL approaches and risks, cache and fallbacks (TG-54)."""

import asyncio
from datetime import UTC, datetime

import pytest

from app.application.asteroids.asteroid_service import AsteroidService
from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.domain.asteroids.models import CloseApproach, ImpactRisk
from app.domain.shared.errors import NotFoundError
from tests.fakes.asteroids import FakeCloseApproachSource, FakeImpactRiskSource
from tests.fakes.cache import FakeCache

LIST_KEY = "asteroids:cad:30:0.05"
LIST_LAST_KEY = "asteroids:last:cad:30:0.05"
DETAIL_KEY = "asteroids:cad:des:99942"
SENTRY_KEY = "asteroids:sentry"
SENTRY_LAST_KEY = "asteroids:last:sentry"
SIX_HOURS = 6 * 3600
ONE_DAY = 24 * 3600
SEVEN_DAYS = 7 * 24 * 3600
FIFTEEN_MINUTES = 15 * 60
CAD_DOWN_KEY = "asteroids:unavailable:cad"
SENTRY_DOWN_KEY = "asteroids:unavailable:sentry"


def _approach(designation: str, day: int) -> CloseApproach:
    return CloseApproach(
        designation=designation,
        approach_at=datetime(2026, 12, day, 12, 0, tzinfo=UTC),
        distance_au=0.01,
        distance_min_au=0.009,
        distance_max_au=0.011,
        velocity_km_s=10.0,
        absolute_magnitude=20.0,
    )


RISKY = _approach("99942", 13)
SAFE = _approach("2026 WZ4", 4)
RISK = ImpactRisk(
    designation="99942",
    impact_probability=1e-5,
    palermo_cumulative=-3.0,
    palermo_max=-3.2,
    torino_max=0,
    potential_impacts=4,
    years="2060-2100",
    diameter_km=0.34,
)


def _service(
    cache: FakeCache | None = None,
) -> tuple[AsteroidService, FakeCloseApproachSource, FakeImpactRiskSource, FakeCache]:
    approaches = FakeCloseApproachSource([RISKY, SAFE])
    risks = FakeImpactRiskSource([RISK])
    cache = cache or FakeCache()
    return AsteroidService(approaches, risks, cache), approaches, risks, cache


# --- List -----------------------------------------------------------------------


async def test_tg54_c1_c2_the_list_joins_the_approaches_and_their_risks() -> None:
    service, approaches, risks, _ = _service()

    result = await service.close_approaches(30, 0.05)

    assert [(item.approach, item.risk) for item in result] == [
        (SAFE, None),
        (RISKY, RISK),
    ]
    assert approaches.calls == [("upcoming", 30, 0.05)]
    assert risks.calls == 1


async def test_tg54_c5_a_second_request_is_served_from_the_cache() -> None:
    service, approaches, risks, cache = _service()
    first = await service.close_approaches(30, 0.05)

    second = await service.close_approaches(30, 0.05)

    assert second == first
    assert len(approaches.calls) == 1
    assert risks.calls == 1
    assert cache.ttls[LIST_KEY] == SIX_HOURS
    assert cache.ttls[SENTRY_KEY] == ONE_DAY
    assert cache.ttls[LIST_LAST_KEY] == SEVEN_DAYS
    assert cache.ttls[SENTRY_LAST_KEY] == SEVEN_DAYS


async def test_tg54_c5_each_window_has_its_own_entry() -> None:
    service, approaches, _, cache = _service()

    await service.close_approaches(30, 0.05)
    await service.close_approaches(7, 0.1)

    assert len(approaches.calls) == 2
    assert "asteroids:cad:7:0.1" in cache.values


async def test_tg54_c6_cad_down_serves_the_last_good_list() -> None:
    service, approaches, _, cache = _service()
    first = await service.close_approaches(30, 0.05)
    cache.expire(LIST_KEY)
    approaches.failing = True

    assert await service.close_approaches(30, 0.05) == first


async def test_tg54_c6_cad_down_without_a_saved_list_is_unavailable() -> None:
    service, approaches, _, _ = _service()
    approaches.failing = True

    with pytest.raises(ExternalServiceError) as error:
        await service.close_approaches(30, 0.05)

    assert error.value.code == ASTEROID_DATA_UNAVAILABLE


async def test_tg54_c6_sentry_down_serves_the_last_good_risks() -> None:
    service, _, risks, cache = _service()
    await service.close_approaches(30, 0.05)
    cache.expire(SENTRY_KEY)
    cache.expire(LIST_KEY)
    risks.failing = True

    result = await service.close_approaches(30, 0.05)

    assert result[1].risk == RISK


async def test_tg54_c6_sentry_down_without_saved_risks_gives_no_risk(
    caplog: pytest.LogCaptureFixture,
) -> None:
    service, _, risks, _ = _service()
    risks.failing = True

    result = await service.close_approaches(30, 0.05)

    assert [item.risk for item in result] == [None, None]
    assert "without impact risk" in caplog.text


async def test_tg54_c5_concurrent_requests_with_an_empty_cache_make_one_call() -> None:
    service, approaches, risks, _ = _service()

    await asyncio.gather(*(service.close_approaches(30, 0.05) for _ in range(5)))

    assert len(approaches.calls) == 1
    assert risks.calls == 1


async def test_tg54_a_cached_value_of_an_older_model_is_a_miss() -> None:
    cache = FakeCache()
    await cache.set(LIST_KEY, '{"old": true}')
    service, approaches, _, _ = _service(cache)

    await service.close_approaches(30, 0.05)

    assert len(approaches.calls) == 1


# --- Detail ---------------------------------------------------------------------


async def test_tg54_c3_the_detail_has_ten_years_of_approaches_and_the_risk() -> None:
    service, approaches, risks, cache = _service()

    detail = await service.detail("99942")

    assert detail.designation == "99942"
    assert detail.approaches == [RISKY]
    assert detail.risk == RISK
    assert approaches.calls == [("of", "99942", 10, 0.2)]
    assert risks.calls == 1
    assert cache.ttls[DETAIL_KEY] == SIX_HOURS


async def test_tg54_c3_an_unknown_designation_is_not_found_and_not_cached() -> None:
    service, _, _, cache = _service()

    with pytest.raises(NotFoundError) as error:
        await service.detail("UNKNOWN")

    assert error.value.code == ASTEROID_NOT_FOUND
    assert not any("UNKNOWN" in key for key in cache.values)


async def test_tg54_c6_cad_down_without_a_saved_detail_is_unavailable() -> None:
    service, approaches, _, _ = _service()
    approaches.failing = True

    with pytest.raises(ExternalServiceError) as error:
        await service.detail("99942")

    assert error.value.code == ASTEROID_DATA_UNAVAILABLE


async def test_tg54_c3_the_detail_finds_the_risk_by_the_designation_of_cad() -> None:
    service, _, _, _ = _service()

    detail = await service.detail(" 99942")

    assert detail.designation == "99942"
    assert detail.risk == RISK


# --- JPL down (review of PR #205) ------------------------------------------------


async def test_tg54_c6_after_a_cad_failure_cad_is_not_called_for_15_minutes() -> None:
    service, approaches, _, cache = _service()
    first = await service.close_approaches(30, 0.05)
    cache.expire(LIST_KEY)
    approaches.failing = True

    assert await service.close_approaches(30, 0.05) == first
    assert await service.close_approaches(30, 0.05) == first

    assert len(approaches.calls) == 2
    assert cache.ttls[CAD_DOWN_KEY] == FIFTEEN_MINUTES


async def test_tg54_c6_cad_down_is_not_called_by_each_waiting_request() -> None:
    service, approaches, _, _ = _service()
    approaches.failing = True

    results = await asyncio.gather(
        *(service.close_approaches(30, 0.05) for _ in range(5)),
        return_exceptions=True,
    )

    assert all(isinstance(r, ExternalServiceError) for r in results)
    assert len(approaches.calls) == 1


async def test_tg54_c6_cad_down_answers_the_detail_without_calling_cad() -> None:
    service, approaches, _, _ = _service()
    approaches.failing = True
    with pytest.raises(ExternalServiceError):
        await service.close_approaches(30, 0.05)

    with pytest.raises(ExternalServiceError) as error:
        await service.detail("99942")

    assert error.value.code == ASTEROID_DATA_UNAVAILABLE
    assert len(approaches.calls) == 1


async def test_tg54_c6_after_a_sentry_failure_sentry_is_not_called_for_15_minutes() -> (
    None
):
    service, _, risks, cache = _service()
    risks.failing = True

    await service.close_approaches(30, 0.05)
    await service.close_approaches(7, 0.1)

    assert risks.calls == 1
    assert cache.ttls[SENTRY_DOWN_KEY] == FIFTEEN_MINUTES
    assert CAD_DOWN_KEY not in cache.values


async def test_tg54_c3_an_unknown_designation_does_not_mark_cad_as_down() -> None:
    service, approaches, _, cache = _service()
    with pytest.raises(NotFoundError):
        await service.detail("UNKNOWN")

    await service.close_approaches(30, 0.05)

    assert CAD_DOWN_KEY not in cache.values
    assert approaches.calls[-1] == ("upcoming", 30, 0.05)


async def test_tg54_c5_a_cad_call_does_not_hold_up_a_sentry_call() -> None:
    cad_lock, sentry_lock = asyncio.Lock(), asyncio.Lock()
    service = AsteroidService(
        FakeCloseApproachSource([RISKY, SAFE]),
        FakeImpactRiskSource([RISK]),
        cache := FakeCache(),
        approaches_lock=cad_lock,
        risks_lock=sentry_lock,
    )
    await service.close_approaches(30, 0.05)
    cache.expire(SENTRY_KEY)

    async with cad_lock:  # A CAD call of another request in progress.
        result = await asyncio.wait_for(service.close_approaches(30, 0.05), 1)

    assert result[1].risk == RISK
