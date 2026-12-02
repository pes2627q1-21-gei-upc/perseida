"""ZoneRecommendationService: nearby zones, cloud cover and score (TG-71)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.application.observation_zones.errors import WEATHER_UNAVAILABLE
from app.application.observation_zones.sky_conditions_service import (
    SkyConditionsService,
)
from app.application.observation_zones.zone_recommendation_service import (
    ZoneRecommendationService,
)
from app.application.shared.errors import ExternalServiceError
from app.domain.observation_zones.errors import OBSERVATION_TIME_OUT_OF_RANGE
from app.domain.observation_zones.models import (
    CloudForecast,
    HourlyCloudCover,
    ObservationZone,
    ZoneDistance,
    ZoneProximity,
)
from app.domain.shared.errors import ValidationError
from tests.fakes.cache import FakeCache
from tests.fakes.observation_zones import (
    FakeCloudForecastSource,
    FakeObservationZoneRepository,
)

NOW = datetime(2026, 12, 1, 18, 20, tzinfo=UTC)
MONTSEC = ObservationZone.create(
    name="Montsec", latitude=42.051897, longitude=0.729644, bortle_class=2
)
GARRAF = ObservationZone.create(
    name="Garraf", latitude=41.3066, longitude=1.8383, bortle_class=5
)
NEAR = ZoneProximity.create(latitude=41.39, longitude=2.17, radius_km=200)


def _forecast(zone: ObservationZone, now_cover: int, later_cover: int) -> CloudForecast:
    """``now_cover`` % in the current hour of NOW, ``later_cover`` % afterwards."""
    start = NOW.replace(minute=0)
    return CloudForecast(
        location=zone.location,
        hours=[
            HourlyCloudCover(
                time=start + timedelta(hours=hour),
                cloud_cover=now_cover if hour == 0 else later_cover,
            )
            for hour in range(15 * 24)
        ],
    )


def _service(
    found: list[ZoneDistance], forecasts: list[CloudForecast]
) -> tuple[
    ZoneRecommendationService, FakeObservationZoneRepository, FakeCloudForecastSource
]:
    zones = FakeObservationZoneRepository(found)
    source = FakeCloudForecastSource(forecasts)
    sky = SkyConditionsService(source, FakeCache(), clock=lambda: NOW)
    return ZoneRecommendationService(zones, sky), zones, source


async def test_tg71_c1_c8_the_zones_come_ranked_with_one_search_and_one_call() -> None:
    service, zones, source = _service(
        [
            ZoneDistance(zone=GARRAF, distance_km=40),
            ZoneDistance(zone=MONTSEC, distance_km=150),
        ],
        [_forecast(GARRAF, 90, 90), _forecast(MONTSEC, 0, 0)],
    )

    recommended = await service.recommend(NEAR)

    assert [item.zone for item in recommended] == [MONTSEC, GARRAF]
    # Montsec: 0.50 * 100 + 0.35 * 87.5 + 0.15 * 25 = 84.375
    # Garraf: 0.50 * 10 + 0.35 * 50 + 0.15 * 80 = 34.5, half up
    assert [item.recommendation_score for item in recommended] == [84, 35]
    assert [item.cloud_coverage for item in recommended] == [0, 90]
    assert [item.distance_km for item in recommended] == [150, 40]
    assert zones.searches == [NEAR]
    assert source.calls == [[GARRAF.location, MONTSEC.location]]


async def test_tg71_c3_the_cloud_cover_is_the_one_of_the_hour_nearest_to_at() -> None:
    service, _, _ = _service(
        [ZoneDistance(zone=MONTSEC, distance_km=10)], [_forecast(MONTSEC, 5, 60)]
    )

    now = await service.recommend(NEAR)
    later = await service.recommend(NEAR, NOW + timedelta(days=3))

    assert [item.cloud_coverage for item in now] == [5]
    assert [item.cloud_coverage for item in later] == [60]


async def test_tg71_c3_an_instant_out_of_range_is_rejected_without_calling() -> None:
    service, _, source = _service(
        [ZoneDistance(zone=MONTSEC, distance_km=10)], [_forecast(MONTSEC, 5, 5)]
    )

    with pytest.raises(ValidationError) as error:
        await service.recommend(NEAR, NOW + timedelta(days=16))

    assert error.value.code == OBSERVATION_TIME_OUT_OF_RANGE
    assert source.calls == []


async def test_tg71_c5_without_zones_it_is_empty_and_open_meteo_is_not_called() -> None:
    service, zones, source = _service([], [])

    assert await service.recommend(NEAR) == []
    assert zones.searches == [NEAR]
    assert source.calls == []


async def test_tg71_c3_c5_an_instant_out_of_range_is_rejected_also_without_zones() -> (
    None
):
    service, _, _ = _service([], [])

    with pytest.raises(ValidationError) as error:
        await service.recommend(NEAR, NOW - timedelta(hours=2))

    assert error.value.code == OBSERVATION_TIME_OUT_OF_RANGE


async def test_tg71_c6_open_meteo_down_without_a_saved_forecast_is_503() -> None:
    service, _, source = _service(
        [ZoneDistance(zone=MONTSEC, distance_km=10)], [_forecast(MONTSEC, 5, 5)]
    )
    source.failing = True

    with pytest.raises(ExternalServiceError) as error:
        await service.recommend(NEAR)

    assert error.value.code == WEATHER_UNAVAILABLE
