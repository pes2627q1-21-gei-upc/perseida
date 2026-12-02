"""JplClient against a simulated JPL SSD API (respx), TG-54.

The fixtures are real answers of JPL (02/12/2026): ``jpl_cad_upcoming.json``
(CAD, next 30 days, 0.05 au or less), ``jpl_cad_apophis.json`` (CAD for 99942
Apophis, next 10 years), ``jpl_cad_invalid_designation.json`` (CAD for an
unknown designation, with status 400) and ``jpl_sentry_summary.json`` (Sentry
summary, cut to its first 5 objects).
"""

import asyncio
import copy
import json
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from pydantic import ValidationError as SettingsError

from app.application.asteroids.errors import ASTEROID_DATA_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.asteroids.errors import ASTEROID_NOT_FOUND
from app.domain.shared.errors import NotFoundError
from app.infrastructure.asteroids.config import JplSettings
from app.infrastructure.asteroids.jpl_client import (
    CAD_PATH,
    JPL_API_URL,
    SENTRY_PATH,
    JplClient,
)

FIXTURES = Path(__file__).resolve().parents[3] / "fixtures"
CAD_URL = f"{JPL_API_URL}{CAD_PATH}"
SENTRY_URL = f"{JPL_API_URL}{SENTRY_PATH}"


def fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture
async def client() -> AsyncIterator[JplClient]:
    async with httpx.AsyncClient() as http:
        yield JplClient(http)


# --- CAD: upcoming approaches ---------------------------------------------------


@respx.mock
async def test_tg54_c1_one_call_gives_the_upcoming_approaches(
    client: JplClient,
) -> None:
    route = respx.get(CAD_URL).respond(json=fixture("jpl_cad_upcoming.json"))

    approaches = await client.upcoming(30, 0.05)

    assert route.call_count == 1
    params = route.calls.last.request.url.params
    assert params["date-min"] == "now"
    assert params["date-max"] == "+30"
    assert params["dist-max"] == "0.05"
    assert len(approaches) == 23
    first = approaches[0]
    assert first.designation == "2026 WK1"
    assert first.approach_at == datetime(2026, 12, 3, 12, 43, tzinfo=UTC)
    assert first.distance_au == pytest.approx(0.0135509316296417)
    assert first.distance_min_au == pytest.approx(0.0134466935411956)
    assert first.distance_max_au == pytest.approx(0.013655153902845)
    assert first.velocity_km_s == pytest.approx(6.29531999637831)
    assert first.absolute_magnitude == pytest.approx(25.848)


@respx.mock
async def test_tg54_c1_no_approach_in_the_window_is_an_empty_list(
    client: JplClient,
) -> None:
    respx.get(CAD_URL).respond(json={"signature": {"version": "1.5"}, "count": 0})

    assert await client.upcoming(1, 0.001) == []


@respx.mock
async def test_tg54_c7_a_row_with_a_missing_or_wrong_value_is_left_out(
    client: JplClient, caplog: pytest.LogCaptureFixture
) -> None:
    answer = copy.deepcopy(fixture("jpl_cad_upcoming.json"))
    answer["data"][0][4] = "far"  # dist
    answer["data"][1] = answer["data"][1][:5]  # too short
    answer["data"][2][3] = "someday"  # cd
    answer["data"][3][10] = None  # h: allowed
    respx.get(CAD_URL).respond(json=answer)

    with caplog.at_level(logging.WARNING):
        approaches = await client.upcoming(30, 0.05)

    # 23 rows in the fixture, 3 of them unreadable.
    assert len(approaches) == 20
    assert approaches[0].absolute_magnitude is None
    assert caplog.text.count("CAD row discarded") == 3


# --- CAD: one object --------------------------------------------------------------


@respx.mock
async def test_tg54_c3_the_approaches_of_one_object_for_ten_years(
    client: JplClient,
) -> None:
    route = respx.get(CAD_URL).respond(json=fixture("jpl_cad_apophis.json"))

    (approach,) = await client.of("99942", 10, 0.2)

    params = route.calls.last.request.url.params
    assert params["des"] == "99942"
    assert params["date-min"] == "now"
    assert params["date-max"] == "+3652"
    assert params["dist-max"] == "0.2"
    assert approach.designation == "99942"
    assert approach.approach_at == datetime(2029, 4, 13, 21, 46, tzinfo=UTC)
    assert approach.absolute_magnitude == pytest.approx(19.09)


@respx.mock
async def test_tg54_c3_an_unknown_designation_is_not_found(
    client: JplClient,
) -> None:
    respx.get(CAD_URL).respond(400, json=fixture("jpl_cad_invalid_designation.json"))

    with pytest.raises(NotFoundError) as error:
        await client.of("ZZZZ NOPE", 10, 0.2)

    assert error.value.code == ASTEROID_NOT_FOUND


@pytest.mark.parametrize(
    ("designation", "message"),
    [
        # Real answers of CAD (02/12/2026, review of PR #205).
        ("*", "invalid character in designation"),
        ("P/2019", "specified object was not found"),
    ],
)
@respx.mock
async def test_tg54_c3_any_400_for_a_designation_is_not_found(
    client: JplClient, designation: str, message: str
) -> None:
    respx.get(CAD_URL).respond(400, json={"message": message, "code": "400"})

    with pytest.raises(NotFoundError) as error:
        await client.of(designation, 10, 0.2)

    assert error.value.code == ASTEROID_NOT_FOUND


@respx.mock
async def test_tg54_c6_a_400_for_the_list_is_unavailable_not_not_found(
    client: JplClient,
) -> None:
    respx.get(CAD_URL).respond(400, json={"message": "invalid value", "code": "400"})

    with pytest.raises(ExternalServiceError) as error:
        await client.upcoming(30, 0.05)

    assert error.value.code == ASTEROID_DATA_UNAVAILABLE


# --- Sentry -------------------------------------------------------------------


@respx.mock
async def test_tg54_c2_one_call_gives_every_risk(client: JplClient) -> None:
    route = respx.get(SENTRY_URL).respond(json=fixture("jpl_sentry_summary.json"))

    risks = await client.risks()

    assert route.call_count == 1
    assert len(risks) == 5
    first = risks[0]
    assert first.designation == "2011 TO"
    assert first.impact_probability == pytest.approx(2.952e-06)
    assert first.palermo_cumulative == pytest.approx(-6.15)
    assert first.palermo_max == pytest.approx(-6.15)
    assert first.torino_max == 0
    assert first.potential_impacts == 1
    assert first.years == "2064-2064"
    assert first.diameter_km == pytest.approx(0.018)


@respx.mock
async def test_tg54_c7_a_sentry_row_with_a_wrong_value_is_left_out(
    client: JplClient, caplog: pytest.LogCaptureFixture
) -> None:
    answer = copy.deepcopy(fixture("jpl_sentry_summary.json"))
    answer["data"][0]["ip"] = "likely"
    del answer["data"][1]["des"]
    answer["data"][2]["diameter"] = None  # allowed: unknown size
    respx.get(SENTRY_URL).respond(json=answer)

    with caplog.at_level(logging.WARNING):
        risks = await client.risks()

    assert len(risks) == 3
    assert risks[0].diameter_km is None
    assert caplog.text.count("Sentry row discarded") == 2


# --- Failures -----------------------------------------------------------------


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(500, text="<html>error</html>"),
        httpx.Response(503, json={"message": "busy"}),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json=[1, 2, 3]),
        httpx.Response(200, json={"count": 1, "data": "rows"}),
    ],
    ids=["500", "503", "not-json", "not-an-object", "data-not-a-list"],
)
@respx.mock
async def test_tg54_c6_an_unusable_answer_is_unavailable(
    client: JplClient, answer: httpx.Response
) -> None:
    respx.get(CAD_URL).mock(return_value=answer)
    respx.get(SENTRY_URL).mock(return_value=answer)

    with pytest.raises(ExternalServiceError) as cad:
        await client.upcoming(30, 0.05)
    with pytest.raises(ExternalServiceError) as sentry:
        await client.risks()

    assert cad.value.code == sentry.value.code == ASTEROID_DATA_UNAVAILABLE


@respx.mock
async def test_tg54_c6_a_timeout_is_unavailable(client: JplClient) -> None:
    respx.get(CAD_URL).mock(side_effect=httpx.ReadTimeout("slow"))

    with pytest.raises(ExternalServiceError) as error:
        await client.upcoming(30, 0.05)

    assert error.value.code == ASTEROID_DATA_UNAVAILABLE


async def _answers_after_a_second(request: httpx.Request) -> httpx.Response:
    await asyncio.sleep(1)
    return httpx.Response(200, json=fixture("jpl_sentry_summary.json"))


@respx.mock
async def test_tg54_c6_the_whole_call_has_a_time_limit() -> None:
    respx.get(SENTRY_URL).mock(side_effect=_answers_after_a_second)

    async with httpx.AsyncClient() as http:
        client = JplClient(http, timeout_seconds=0.05)
        with pytest.raises(ExternalServiceError) as error:
            await client.risks()

    assert error.value.code == ASTEROID_DATA_UNAVAILABLE


# --- Settings -----------------------------------------------------------------


@respx.mock
async def test_tg54_the_url_can_be_another_one() -> None:
    other = "https://jpl.example"
    route = respx.get(f"{other}{SENTRY_PATH}").respond(
        json=fixture("jpl_sentry_summary.json")
    )

    async with httpx.AsyncClient() as http:
        await JplClient(http, other).risks()

    assert route.call_count == 1


def test_tg54_the_settings_default_to_jpl_without_any_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("JPL_API_URL", raising=False)

    settings = JplSettings(_env_file=None)

    assert settings.jpl_api_url == JPL_API_URL == "https://ssd-api.jpl.nasa.gov"
    assert settings.jpl_connect_timeout_seconds == 3
    assert settings.jpl_timeout_seconds == 10


@pytest.mark.parametrize("url", ["http://ssd-api.jpl.nasa.gov", "ftp://x", "nope"])
def test_tg54_only_an_https_url_is_accepted(
    monkeypatch: pytest.MonkeyPatch, url: str
) -> None:
    monkeypatch.setenv("JPL_API_URL", url)

    with pytest.raises(SettingsError):
        JplSettings(_env_file=None)
