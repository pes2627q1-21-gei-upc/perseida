"""Contract fuzzing of the whole API with schemathesis (TG-360, US #360).

The app runs in process (ASGI, with its lifespan) over PostgreSQL and Redis for
real; Google, the NASA, Launch Library 2 and the USNO are simulated with respx,
so nothing leaves the machine. The seed is fixed: a failure reproduces.
"""

import asyncio
import json
import os
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import asyncpg  # type: ignore[import-untyped]
import pytest
import respx
import schemathesis
from alembic.config import Config
from redis.asyncio import Redis
from schemathesis.config import SchemathesisConfig
from schemathesis.python import asgi

from alembic import command
from app.infrastructure.apod.nasa_client import APOD_URL
from app.infrastructure.apod.nasa_feed_client import FEED_URL
from app.infrastructure.asteroids.jpl_client import CAD_PATH, JPL_API_URL, SENTRY_PATH
from app.infrastructure.auth.google_verifier import GOOGLE_CERTS_URL
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.events.launch_library import LAUNCH_LIBRARY_URL
from app.infrastructure.events.usno import USNO_SOLAR_URL
from app.infrastructure.events.usno_local import USNO_LOCAL_URL
from app.infrastructure.meeting_points.config import SpotwiseSettings
from app.infrastructure.observation_zones.open_meteo import OPEN_METEO_URL
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.dependencies import get_posts_settings
from app.infrastructure.reports.dependencies import get_reports_settings
from app.infrastructure.scheduler.dependencies import get_scheduler_settings
from app.main import create_app
from tests.factories.google import CLIENT_ID, KEY, jwk, token
from tests.integration.problem_check import check_problem_details

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="Contract tests require PostgreSQL and Redis (POSTGRES_HOST, REDIS_HOST)",
)

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
SEED = 360
MAX_EXAMPLES = 25
# The valid APOD dates (1995-06-16 .. today) cannot be written in OpenAPI: the upper
# bound moves, so the declared 422 for a date outside them is an expected answer.
APOD_EXPECTED_STATUSES = ["2xx", "3xx", "401", "403", "404", "409", "422", "429", "5xx"]
# A valid body still answers 409 (already answered or another day) or 422 (a
# question_id that is not today's): the schema cannot express "today's question".
QUIZ_ANSWER_EXPECTED_STATUSES = ["2xx", "401", "403", "409", "422", "5xx"]
# A valid outing body still answers 422 (an event that does not exist, a start in
# the past) or 404 and 403 (another id, another author): the schema cannot say so.
# GET /api/outings also answers 422 INVALID_CURSOR for a string that the API did not
# issue as a cursor (TG-644).
OUTING_EXPECTED_STATUSES = ["2xx", "401", "403", "404", "422", "5xx"]
# A string the schema accepts can still be blank once trimmed (POST_TEXT_EMPTY) or
# not be a cursor issued by the API (INVALID_CURSOR): both are a declared 422 (TG-628).
# Random bytes are a valid multipart body but not an image: a declared 422 INVALID_IMAGE
# (TG-949).
CHAT_IMAGE_EXPECTED_STATUSES = ["2xx", "401", "403", "413", "422", "429", "5xx"]
POSTS_EXPECTED_STATUSES = ["2xx", "401", "403", "404", "422", "5xx"]
# Filters the schema accepts can still be a declared 422 together: a range of more
# than 90 days, ``from`` after ``to`` or lat without lon (TG-51).
EVENTS_LIST_EXPECTED_STATUSES = ["2xx", "422", "429", "5xx"]
# The sheet of an event answers 404 for an id that is not stored and 422 for a
# lat without lon (or the reverse), which the schema cannot say (TG-55).
EVENT_DETAILS_EXPECTED_STATUSES = ["2xx", "404", "422", "429", "5xx"]
# ``at`` must be from the current hour to now + 15 days and the schema cannot
# say so: a schema-valid instant still answers a declared 422 (TG-71).
RECOMMENDED_ZONES_EXPECTED_STATUSES = ["2xx", "401", "403", "422", "5xx"]
# "At least one lead time when there are categories" links two fields and the schema
# cannot say so: a valid body still answers a declared 422 (TG-74).
NOTIFICATION_PREFERENCES_EXPECTED_STATUSES = ["2xx", "401", "403", "422", "5xx"]
# A cursor the schema accepts (a string up to 256 characters) can still be one the
# API did not issue: the declared 422 INVALID_FOLLOW_CURSOR (TG-62).
FOLLOW_LISTS_EXPECTED_STATUSES = ["2xx", "401", "403", "404", "422", "5xx"]
POSTS_OPERATIONS = (
    "POST /api/events/{event_id}/posts",
    "GET /api/events/{event_id}/posts",
    "POST /api/posts",
    "GET /api/posts",
    "PATCH /api/posts/{post_id}",
    "POST /api/posts/{post_id}/comments",
    "GET /api/posts/{post_id}/comments",
    # A valid vote still answers 404 (post or event not stored) or 422 (own photo,
    # without photo, of another event): the schema cannot say so (TG-67).
    "PUT /api/events/{event_id}/photo-vote",
    "DELETE /api/events/{event_id}/photo-vote",
    "GET /api/events/{event_id}/best-photo",
)
# A valid report body still answers 404 (the content does not exist) or 409 / 422
# (already reported, own content); the fuzzed session is a plain user, so the queue
# and the resolution answer 403, and a cursor the schema accepts can be a 422
# (INVALID_CURSOR) (TG-80): the schema cannot say so.
REPORTS_EXPECTED_STATUSES = ["2xx", "401", "403", "404", "409", "422", "5xx"]
# A valid challenge body still answers 422 (oneself, or someone without a direct
# conversation) and valid answers too (not one per question): the schema cannot
# say so (TG-97).
MINIGAME_EXPECTED_STATUSES = ["2xx", "401", "403", "404", "409", "422", "5xx"]
MINIGAME_OPERATIONS = (
    "POST /api/minigame/challenges",
    "POST /api/minigame/challenges/{challenge_id}/answers",
)
REPORTS_OPERATIONS = (
    "POST /api/reports",
    "GET /api/admin/reports",
    "PATCH /api/admin/reports/{report_id}",
)
# operation_id and the error statuses each report operation documents as problem+json
# (400: a body that cannot be decoded, as in every operation that takes a body).
REPORTS_CONTRACT = {
    ("/api/reports", "post"): (
        "create_report",
        ("400", "401", "404", "409", "422", "429"),
    ),
    ("/api/admin/reports", "get"): ("list_reports", ("401", "403", "422")),
    ("/api/admin/reports/{report_id}", "patch"): (
        "resolve_report",
        ("400", "401", "403", "404", "409", "422"),
    ),
}


def _migrate() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


async def _clean_state() -> None:
    settings = DatabaseSettings()
    connection = await asyncpg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password,
        database=settings.postgres_db,
    )
    redis = Redis.from_url(RedisSettings().redis_url)
    try:
        await connection.execute(
            "TRUNCATE users, user_identities, daily_streaks, apod CASCADE"
        )
        for pattern in ("session:*", "user_sessions:*", "cache:apod:*", "cache:quiz:*"):
            async for key in redis.scan_iter(match=pattern):
                await redis.delete(key)
    finally:
        await connection.close()
        await redis.aclose()


@pytest.fixture(scope="module")
def api_schema() -> Iterator[Any]:
    mp = pytest.MonkeyPatch()
    mp.setenv("SCHEDULER_ENABLED", "false")
    mp.setenv("GOOGLE_CLIENT_IDS", CLIENT_ID)
    mp.setenv("JWT_SECRET", "c" * 32)
    mp.setenv("NASA_API_KEY", "contract-test-key")
    # Do not read a local backend/.env: a Spotwise token there would make the
    # meeting points call Spotwise instead of serving the examples.
    mp.setitem(SpotwiseSettings.model_config, "env_file", None)
    mp.delenv("SPOTWISE_API_TOKEN", raising=False)
    # Every fuzzed PATCH/DELETE comes from the same session: the per-user write
    # limit (TG-645) would turn them into 429 and hide the contract. Its 429 is
    # covered by the posts router and service tests.
    mp.setenv("POSTS_WRITE_RATE_LIMIT", "100000")
    # The same for the per-user report limit (TG-786); its 429 is covered by the
    # report service, dependency and API tests.
    mp.setenv("REPORTS_WRITE_RATE_LIMIT", "100000")
    get_scheduler_settings.cache_clear()
    get_posts_settings.cache_clear()
    get_reports_settings.cache_clear()
    _migrate()
    asyncio.run(_clean_state())
    apod = json.loads((FIXTURES / "nasa_apod_image.json").read_text(encoding="utf-8"))
    eclipses = json.loads(
        (FIXTURES / "usno_solar_eclipses_2026.json").read_text(encoding="utf-8")
    )
    local_eclipse = json.loads(
        (FIXTURES / "usno_solar_eclipse_local_total_2026-08-12.json").read_text(
            encoding="utf-8"
        )
    )
    launches = json.loads(
        (FIXTURES / "launch_library_2_upcoming.json").read_text(encoding="utf-8")
    )
    with respx.mock(assert_all_called=False) as external:
        external.get(GOOGLE_CERTS_URL).respond(json={"keys": [jwk(KEY, "k1")]})
        external.get(FEED_URL).respond(503)
        external.get(APOD_URL).respond(json=apod)
        external.get(LAUNCH_LIBRARY_URL).respond(json=launches)
        external.get(USNO_SOLAR_URL).respond(json=eclipses)
        external.get(USNO_LOCAL_URL).respond(json=local_eclipse)
        # Open-Meteo down: the zones answer their declared 503 (TG-71).
        external.get(OPEN_METEO_URL).respond(503)
        # JPL with its real answers: the asteroids answer 200 (TG-54).
        external.get(f"{JPL_API_URL}{CAD_PATH}").respond(
            json=json.loads((FIXTURES / "jpl_cad_upcoming.json").read_text("utf-8"))
        )
        external.get(f"{JPL_API_URL}{SENTRY_PATH}").respond(
            json=json.loads((FIXTURES / "jpl_sentry_summary.json").read_text("utf-8"))
        )
        config = SchemathesisConfig.from_dict(
            {
                "seed": SEED,
                "generation": {"max-examples": MAX_EXAMPLES, "deterministic": True},
                "operations": [
                    {
                        "include-name": "GET /api/apod",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": APOD_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "POST /api/quiz/today/answer",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": QUIZ_ANSWER_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "POST /api/chat/images",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": CHAT_IMAGE_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "POST /api/outings",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": OUTING_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "GET /api/outings",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": OUTING_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "PATCH /api/outings/{outing_id}",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": OUTING_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "PUT /api/users/me/notification-preferences",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": (
                                    NOTIFICATION_PREFERENCES_EXPECTED_STATUSES
                                )
                            }
                        },
                    },
                    {
                        "include-name": "GET /api/observation-zones/recommended",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": (
                                    RECOMMENDED_ZONES_EXPECTED_STATUSES
                                )
                            }
                        },
                    },
                    {
                        "include-name": "GET /api/events",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": EVENTS_LIST_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        "include-name": "GET /api/events/{event_id}/details",
                        "checks": {
                            "positive_data_acceptance": {
                                "expected-statuses": EVENT_DETAILS_EXPECTED_STATUSES
                            }
                        },
                    },
                    {
                        # By design (TG-73): a device_token that is not text is
                        # ignored, never rejected: the logout cannot fail for it.
                        "include-name": "POST /api/auth/logout",
                        "checks": {"negative_data_rejection": {"enabled": False}},
                    },
                    *(
                        {
                            "include-name": name,
                            "checks": {
                                "positive_data_acceptance": {
                                    "expected-statuses": (
                                        FOLLOW_LISTS_EXPECTED_STATUSES
                                    )
                                }
                            },
                        }
                        for name in (
                            "GET /api/users/{user_id}/followers",
                            "GET /api/users/{user_id}/following",
                        )
                    ),
                    *(
                        {
                            "include-name": name,
                            "checks": {
                                "positive_data_acceptance": {
                                    "expected-statuses": POSTS_EXPECTED_STATUSES
                                }
                            },
                        }
                        for name in POSTS_OPERATIONS
                    ),
                    *(
                        {
                            "include-name": name,
                            "checks": {
                                "positive_data_acceptance": {
                                    "expected-statuses": REPORTS_EXPECTED_STATUSES
                                }
                            },
                        }
                        for name in REPORTS_OPERATIONS
                    ),
                    *(
                        {
                            "include-name": name,
                            "checks": {
                                "positive_data_acceptance": {
                                    "expected-statuses": MINIGAME_EXPECTED_STATUSES
                                }
                            },
                        }
                        for name in MINIGAME_OPERATIONS
                    ),
                ],
            }
        )
        app = create_app()
        try:
            yield schemathesis.openapi.from_asgi(
                "/api/openapi.json", app, config=config
            )
        finally:
            asgi.shutdown_lifespans()
            asyncio.run(_clean_state())
            mp.undo()
            get_scheduler_settings.cache_clear()
            get_posts_settings.cache_clear()
            get_reports_settings.cache_clear()


schema = schemathesis.pytest.from_fixture("api_schema")


# No caching: a fuzzed logout revokes its session and must not leave the next
# private requests answering 401.
@schemathesis.auth(refresh_interval=None)
class SessionAuth:
    """Real login against the app with a throwaway-key Google token."""

    def get(self, case: Any, context: Any) -> str:
        with asgi.get_client(context.app) as client:
            response = client.post(
                "/api/auth/google",
                json={"id_token": token(sub="contract-user", email="c@example.test")},
            )
        access_token: str = response.json()["access_token"]
        return access_token

    def set(self, case: Any, data: str, context: Any) -> None:
        case.headers = {**(case.headers or {}), "Authorization": f"Bearer {data}"}


def test_tg51_the_contract_covers_the_events_list(api_schema: Any) -> None:
    # Schemathesis fuzzes every operation of the OpenAPI: GET /api/events must be
    # one of them, with its 422 for filters that only fail together.
    assert "get" in api_schema.raw_schema["paths"]["/api/events"]


@pytest.mark.parametrize(("path", "method"), list(REPORTS_CONTRACT))
def test_tg80_the_contract_covers_the_reports_endpoints(
    api_schema: Any, path: str, method: str
) -> None:
    # Schemathesis only fuzzes what the OpenAPI has: each report operation must be
    # there, with the operation_id the frontend client is generated from and every
    # error documented as problem+json (ADR-0018), not as a bare status.
    operation = api_schema.raw_schema["paths"][path][method]
    operation_id, error_statuses = REPORTS_CONTRACT[(path, method)]

    assert operation["operationId"] == operation_id
    for status in error_statuses:
        content = operation["responses"][status]["content"]
        assert list(content) == ["application/problem+json"], status
        assert content["application/problem+json"]["schema"] == {
            "$ref": "#/components/schemas/ProblemDetails"
        }, status


def test_tg80_the_report_responses_are_documented_with_their_schema(
    api_schema: Any,
) -> None:
    paths = api_schema.raw_schema["paths"]

    created = paths["/api/reports"]["post"]["responses"]["201"]["content"]
    queue = paths["/api/admin/reports"]["get"]["responses"]["200"]["content"]
    resolved = paths["/api/admin/reports/{report_id}"]["patch"]["responses"]["200"]

    for content in (created, queue, resolved["content"]):
        assert "application/json" in content
    # The queue is a page: items and the cursor of the next one.
    queue_ref = queue["application/json"]["schema"]["$ref"].rsplit("/", 1)[-1]
    page = api_schema.raw_schema["components"]["schemas"][queue_ref]
    assert {"items", "next_cursor"} <= set(page["properties"])


@schema.parametrize()
def test_api_keeps_its_openapi_contract(case: Any) -> None:
    # US #360 criteris 1, 2 i 3: no 5xx, respostes segons l'esquema i errors RFC 9457
    case.call_and_validate(additional_checks=[check_problem_details])
