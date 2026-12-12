"""/api/minigame: challenge, round, answers and record (TG-97)."""

import random
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.minigame.minigame_service import (
    MINIGAME_NO_CONVERSATION,
    MinigameService,
)
from app.application.users.user_service import UserService
from app.domain.auth.models import GoogleIdentity
from app.domain.minigame.models import (
    CHALLENGE_TTL,
    MINIGAME_ALREADY_PLAYED,
    MINIGAME_ANSWERS_INVALID,
    MINIGAME_CANNOT_CHALLENGE_SELF,
    MINIGAME_CHALLENGE_EXPIRED,
    MINIGAME_CHALLENGE_NOT_FOUND,
    MINIGAME_NOT_STARTED,
    ROUND_SIZE,
    MinigameTopic,
    Play,
)
from app.domain.shared.language import Language
from app.domain.users.models import User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.minigame.dependencies import get_minigame_service
from app.infrastructure.minigame.router import router
from app.infrastructure.users.dependencies import get_user_service
from tests.factories.minigame import (
    CHALLENGER_ID,
    CORRECT_OPTION,
    CREATED_AT,
    OPPONENT_ID,
    make_question,
    make_translation,
    question_id,
)
from tests.fakes.activity_log import FakeActivityLog
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)
from tests.fakes.minigame import (
    FakeChallengeAudience,
    FakeQuestionBank,
    InMemoryChallengeRepository,
    RecordingAnnouncer,
)
from tests.fakes.users import InMemoryUserRepository

CHALLENGES = "/api/minigame/challenges"
RECORD = "/api/minigame/record"
PROBLEM_JSON = "application/problem+json"
IDENTITY = GoogleIdentity(google_sub="google-123", email="ana@example.com")
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
TOPICS = list(MinigameTopic)
BANK = FakeQuestionBank(
    make_question(
        question_id(n),
        topic=TOPICS[n % 3],
        translations={
            language: make_translation(language, statement=f"P{n} ({language.value})")
            for language in Language
        },
    )
    for n in range(1, 13)
)
ALL_RIGHT = [CORRECT_OPTION] * ROUND_SIZE


@dataclass
class World:
    """What the API runs over: the session is the challenger (``CHALLENGER_ID``)."""

    repo: InMemoryChallengeRepository = field(
        default_factory=InMemoryChallengeRepository
    )
    log: FakeActivityLog = field(default_factory=FakeActivityLog)
    now: datetime = CREATED_AT
    language: Language = Language.CA

    def service(self) -> MinigameService:
        return MinigameService(
            BANK,
            self.repo,
            FakeChallengeAudience((CHALLENGER_ID, OPPONENT_ID)),
            self.log,
            announcer=RecordingAnnouncer(),
            clock=lambda: self.now,
            rng=random.Random(5),
        )


@pytest.fixture
def world() -> World:
    return World()


@pytest.fixture
async def api(world: World) -> AsyncIterator[tuple[AsyncClient, dict[str, str]]]:
    auth = AuthService(
        FakeGoogleTokenVerifier(IDENTITY),
        FakeTokenCodec(),
        InMemorySessionStore(),
        FakeAccountGateway(),
        DURATIONS,
    )
    user = User.create(google_sub="google-123", email="ana@example.com").model_copy(
        update={"id": CHALLENGER_ID, "preferred_language": world.language}
    )
    app = FastAPI()
    app.include_router(router, prefix="/api")
    register_error_handlers(app)
    app.dependency_overrides[get_auth_service] = lambda: auth
    app.dependency_overrides[get_user_service] = lambda: UserService(
        InMemoryUserRepository(user)
    )
    app.dependency_overrides[get_minigame_service] = world.service
    tokens = await auth.login("google-id-token")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http, {"Authorization": f"Bearer {tokens.access_token}"}


async def _challenge(api: tuple[AsyncClient, dict[str, str]]) -> dict[str, Any]:
    client, headers = api
    response = await client.post(
        CHALLENGES, json={"opponent_id": str(OPPONENT_ID)}, headers=headers
    )
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


async def _round(
    api: tuple[AsyncClient, dict[str, str]],
    challenge_id: str,
    json: dict[str, Any] | None = None,
    params: dict[str, str] | None = None,
) -> Response:
    client, headers = api
    return await client.post(
        f"{CHALLENGES}/{challenge_id}/round", json=json, params=params, headers=headers
    )


async def _answers(
    api: tuple[AsyncClient, dict[str, str]], challenge_id: str, answers: list[Any]
) -> Response:
    client, headers = api
    return await client.post(
        f"{CHALLENGES}/{challenge_id}/answers",
        json={"answers": answers},
        headers=headers,
    )


def _problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


# --- Session --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", CHALLENGES),
        ("GET", f"{CHALLENGES}/{uuid.UUID(int=1)}"),
        ("POST", f"{CHALLENGES}/{uuid.UUID(int=1)}/round"),
        ("POST", f"{CHALLENGES}/{uuid.UUID(int=1)}/answers"),
        ("GET", RECORD),
    ],
)
async def test_without_a_session_is_401(
    api: tuple[AsyncClient, dict[str, str]], method: str, path: str
) -> None:
    client, _ = api

    response = await client.request(method, path)

    _problem(response, 401, INVALID_SESSION)


# --- Challenge ------------------------------------------------------------------


async def test_c1_a_challenge_is_created_for_the_session(
    api: tuple[AsyncClient, dict[str, str]], world: World
) -> None:
    body = await _challenge(api)

    assert set(body) == {
        "id",
        "challenger_id",
        "opponent_id",
        "created_at",
        "expires_at",
        "status",
        "my_score",
        "result",
    }
    assert body["challenger_id"] == str(CHALLENGER_ID)
    assert body["opponent_id"] == str(OPPONENT_ID)
    assert body["status"] == "to_play"
    assert body["my_score"] is None and body["result"] is None
    assert body["created_at"].startswith("2026-12-04T18:00:00")
    assert body["expires_at"].startswith("2026-12-06T18:00:00")
    assert len(world.repo.challenges) == 1


async def test_c1_challenging_oneself_is_422(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    client, headers = api

    response = await client.post(
        CHALLENGES, json={"opponent_id": str(CHALLENGER_ID)}, headers=headers
    )

    _problem(response, 422, MINIGAME_CANNOT_CHALLENGE_SELF)


async def test_c1_challenging_someone_without_a_conversation_is_422(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    client, headers = api

    response = await client.post(
        CHALLENGES, json={"opponent_id": str(question_id(999))}, headers=headers
    )

    _problem(response, 422, MINIGAME_NO_CONVERSATION)


async def test_an_unknown_field_is_rejected(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    client, headers = api

    response = await client.post(
        CHALLENGES,
        json={"opponent_id": str(OPPONENT_ID), "score": 10},
        headers=headers,
    )

    assert response.status_code == 422


async def test_a_challenge_of_others_is_404(
    api: tuple[AsyncClient, dict[str, str]], world: World
) -> None:
    client, headers = api

    response = await client.get(f"{CHALLENGES}/{uuid.UUID(int=77)}", headers=headers)

    _problem(response, 404, MINIGAME_CHALLENGE_NOT_FOUND)


# --- Round ----------------------------------------------------------------------


async def test_c2_c6_the_round_has_ten_questions_in_the_language_without_answers(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    challenge = await _challenge(api)

    response = await _round(api, challenge["id"], params={"lang": "es"})

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "challenge_id",
        "language",
        "questions",
        "started_at",
        "untimed",
        "time_limit_seconds",
        "deadline",
        "seconds_left",
    }
    assert body["language"] == "es"
    assert len(body["questions"]) == ROUND_SIZE
    assert set(body["questions"][0]) == {"statement", "options"}
    assert body["questions"][0]["statement"].endswith("(es)")
    assert len(body["questions"][0]["options"]) == 4
    assert body["time_limit_seconds"] == 60
    assert body["deadline"].startswith("2026-12-04T18:01:00")
    assert body["seconds_left"] == 60


async def test_c6_the_round_follows_the_language_of_the_user_by_default(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    challenge = await _challenge(api)

    response = await _round(api, challenge["id"])

    assert response.json()["language"] == "ca"


async def test_c6_the_round_can_be_played_without_time_limit(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    challenge = await _challenge(api)

    response = await _round(api, challenge["id"], json={"untimed": True})

    body = response.json()
    assert body["untimed"] is True
    assert body["time_limit_seconds"] is None
    assert body["deadline"] is None
    assert body["seconds_left"] is None


async def test_c3_an_expired_challenge_cannot_be_played(
    api: tuple[AsyncClient, dict[str, str]], world: World
) -> None:
    challenge = await _challenge(api)
    world.now = CREATED_AT + CHALLENGE_TTL

    response = await _round(api, challenge["id"])

    _problem(response, 409, MINIGAME_CHALLENGE_EXPIRED)


# --- Answers --------------------------------------------------------------------


async def test_c2_c4_the_answers_are_scored_with_the_right_ones_and_the_record(
    api: tuple[AsyncClient, dict[str, str]], world: World
) -> None:
    challenge = await _challenge(api)
    await _round(api, challenge["id"])
    world.now = CREATED_AT + timedelta(seconds=30)
    answers: list[Any] = [*ALL_RIGHT[:7], None, 0, 0]

    response = await _answers(api, challenge["id"], answers)

    assert response.status_code == 200
    assert response.json() == {
        "score": 7,
        "timed_out": False,
        "answers": answers,
        "correct_options": ALL_RIGHT,
        "best_score": 7,
        "record_beaten": False,
        "result": None,
    }


async def test_c3_once_both_have_played_the_result_comes_back(
    api: tuple[AsyncClient, dict[str, str]], world: World
) -> None:
    challenge = await _challenge(api)
    challenge_id = uuid.UUID(challenge["id"])
    # The opponent played first and got 4.
    stored = world.repo.challenges[challenge_id]
    world.repo.challenges[challenge_id] = stored.model_copy(
        update={
            "plays": (
                Play(
                    user_id=OPPONENT_ID,
                    started_at=CREATED_AT,
                    untimed=True,
                    answers=(CORRECT_OPTION,) * 4 + (0,) * 6,
                    score=4,
                    finished_at=CREATED_AT,
                ),
            )
        }
    )
    await _round(api, challenge["id"])

    response = await _answers(api, challenge["id"], ALL_RIGHT)

    assert response.json()["result"] == {
        "challenger_score": ROUND_SIZE,
        "opponent_score": 4,
        "winner_id": str(CHALLENGER_ID),
        "challenger_untimed": False,
        "opponent_untimed": True,
    }
    client, headers = api
    view = (await client.get(f"{CHALLENGES}/{challenge['id']}", headers=headers)).json()
    assert view["status"] == "complete"
    assert view["my_score"] == ROUND_SIZE
    assert view["result"]["winner_id"] == str(CHALLENGER_ID)
    assert view["result"]["opponent_untimed"] is True


async def test_c2_answers_without_the_round_are_409(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    challenge = await _challenge(api)

    response = await _answers(api, challenge["id"], ALL_RIGHT)

    _problem(response, 409, MINIGAME_NOT_STARTED)


async def test_c2_answering_twice_is_409(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    challenge = await _challenge(api)
    await _round(api, challenge["id"])
    await _answers(api, challenge["id"], ALL_RIGHT)

    response = await _answers(api, challenge["id"], ALL_RIGHT)
    round_again = await _round(api, challenge["id"])

    _problem(response, 409, MINIGAME_ALREADY_PLAYED)
    _problem(round_again, 409, MINIGAME_ALREADY_PLAYED)


@pytest.mark.parametrize(
    "answers", [ALL_RIGHT[:-1], [*ALL_RIGHT[:-1], 7]], ids=["nine", "option 7"]
)
async def test_c2_answers_that_are_not_one_option_per_question_are_422(
    api: tuple[AsyncClient, dict[str, str]], answers: list[Any]
) -> None:
    challenge = await _challenge(api)
    await _round(api, challenge["id"])

    response = await _answers(api, challenge["id"], answers)

    _problem(response, 422, MINIGAME_ANSWERS_INVALID)


# --- Record ---------------------------------------------------------------------


async def test_c4_the_record_is_null_before_playing_and_the_best_score_after(
    api: tuple[AsyncClient, dict[str, str]],
) -> None:
    client, headers = api
    before = (await client.get(RECORD, headers=headers)).json()
    challenge = await _challenge(api)
    await _round(api, challenge["id"])
    await _answers(api, challenge["id"], ALL_RIGHT[:6] + [0, 0, 0, 0])

    after = (await client.get(RECORD, headers=headers)).json()

    assert before == {"best_score": None}
    assert after == {"best_score": 6}
