"""Follows API with PostgreSQL and Redis for real (TG-62, tasks #745 and #746).

Criterion 3 (API): follow/unfollow, followers/following by cursor, the set of
followed ids and the counters of the public profile. Criterion 2: every rule and
its error code. Criterion 5: the first follow unlocks the achievements. Only Google
is simulated; the app is wired as the lifespan does it, with the real session
store, user repository, follows table and achievements. Everything runs inside one
transaction per test that is rolled back, so no row of this module is left behind.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from alembic import command
from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.devices.device_service import PushService
from app.domain.devices.models import Platform
from app.infrastructure.auth.google_verifier import (
    GOOGLE_CERTS_URL,
    GoogleJwksVerifier,
)
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.cache.redis_subscriptions import RedisSubscriptions
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.dependencies import build_user_service
from app.main import create_app
from tests.factories.google import CLIENT_ID, KEY, jwk, token
from tests.fakes.devices import FakePushSender, InMemoryDeviceRegistry
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

PROBLEM_JSON = "application/problem+json"
IDS = "/api/users/me/following/ids"
ACHIEVEMENTS = "/api/users/me/achievements"


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


@pytest.fixture
def google_certs() -> Iterator[respx.Route]:
    with respx.mock(assert_all_called=False) as mock:
        yield mock.get(GOOGLE_CERTS_URL).respond(json={"keys": [jwk(KEY, "k1")]})


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept(_schema_at_head: None) -> Iterator[None]:
    # The tests must leave the configured database as they found it.
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
async def connection() -> AsyncIterator[AsyncConnection]:
    """One connection inside a transaction that is rolled back after the test."""
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


@pytest.fixture
def factory(connection: AsyncConnection) -> async_sessionmaker[AsyncSession]:
    # Each commit of the app becomes a savepoint of the test's transaction.
    return async_sessionmaker(
        bind=connection,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
async def client(
    google_certs: respx.Route,
    factory: async_sessionmaker[AsyncSession],
    redis: Redis,
) -> AsyncIterator[AsyncClient]:
    users = build_user_service(factory)
    async with httpx.AsyncClient() as google:
        app: FastAPI = create_app()
        # The subscription service is built per request from this session factory
        # and the Redis of the app (the pub/sub that announces a lost chat room).
        app.state.session_factory = factory
        app.state.redis = redis
        app.state.redis_subscriptions = RedisSubscriptions(redis, queue_size=100)
        app.state.user_service = users
        app.state.auth_service = AuthService(
            GoogleJwksVerifier(google, [CLIENT_ID]),
            JwtTokenCodec("s" * 40),
            RedisSessionStore(redis, RedisPubSub(redis)),
            UserAccountGateway(users),
            SessionDurations(access_seconds=900, refresh_seconds=2_592_000),
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as http:
            yield http


async def login_headers(client: AsyncClient) -> dict[str, str]:
    sub = f"it-{uuid.uuid4().hex}"
    id_token = token(sub=sub, email=f"{sub}@example.test", name="Ana")
    response = await client.post("/api/auth/google", json={"id_token": id_token})
    tokens: dict[str, Any] = response.json()
    return {"Authorization": f"Bearer {tokens['access_token']}"}


async def user_id_of(client: AsyncClient, headers: dict[str, str]) -> uuid.UUID:
    response = await client.get("/api/users/me", headers=headers)
    return uuid.UUID(response.json()["id"])


async def new_user(client: AsyncClient) -> tuple[dict[str, str], uuid.UUID]:
    headers = await login_headers(client)
    return headers, await user_id_of(client, headers)


def follow_path(user_id: uuid.UUID | str) -> str:
    return f"/api/users/{user_id}/follow"


def followers_path(user_id: uuid.UUID | str) -> str:
    return f"/api/users/{user_id}/followers"


def following_path(user_id: uuid.UUID | str) -> str:
    return f"/api/users/{user_id}/following"


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


async def set_state(
    connection: AsyncConnection,
    user_id: uuid.UUID,
    *,
    status: str = "active",
    deleted: bool = False,
) -> None:
    await connection.execute(
        text(
            "UPDATE users SET status = :status,"
            " deleted_at = CASE WHEN :deleted THEN now() END WHERE id = :id"
        ),
        {"status": status, "deleted": deleted, "id": user_id},
    )


async def block(
    connection: AsyncConnection, blocker: uuid.UUID, blocked: uuid.UUID
) -> None:
    await connection.execute(
        text("INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (:a, :b)"),
        {"a": blocker, "b": blocked},
    )


async def follow_rows(
    connection: AsyncConnection, follower: uuid.UUID, followed: uuid.UUID
) -> int:
    rows = await connection.execute(
        text(
            "SELECT count(*) FROM follows"
            " WHERE follower_id = :follower AND followed_id = :followed"
        ),
        {"follower": follower, "followed": followed},
    )
    return int(rows.scalar_one())


async def follows(
    client: AsyncClient, headers: dict[str, str], target: uuid.UUID
) -> None:
    response = await client.post(follow_path(target), headers=headers)
    assert response.status_code == 204


# --- authentication ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", follow_path(uuid.uuid7())),
        ("DELETE", follow_path(uuid.uuid7())),
        ("GET", followers_path(uuid.uuid7())),
        ("GET", following_path(uuid.uuid7())),
        ("GET", IDS),
    ],
    ids=["follow", "unfollow", "followers", "following", "ids"],
)
async def test_tg62_c3_every_follow_endpoint_without_a_token_is_401(
    client: AsyncClient, method: str, path: str
) -> None:
    # testing.md: endpoints privats sense sessio -> 100 % rebutjats
    assert_problem(await client.request(method, path), 401, INVALID_SESSION)


async def test_tg62_c3_a_forged_token_is_401(client: AsyncClient) -> None:
    response = await client.post(
        follow_path(uuid.uuid7()), headers={"Authorization": "Bearer forged"}
    )

    assert_problem(response, 401, INVALID_SESSION)


# --- follow and unfollow (criteria 2 and 3) --------------------------------------


async def test_tg62_c3_follow_is_204_without_body_and_stores_one_row(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)

    first = await client.post(follow_path(bob_id), headers=ana)
    second = await client.post(follow_path(bob_id), headers=ana)

    assert (first.status_code, second.status_code) == (204, 204)
    assert (first.content, second.content) == (b"", b"")
    assert await follow_rows(connection, ana_id, bob_id) == 1
    assert await follow_rows(connection, bob_id, ana_id) == 0


async def test_tg62_c3_unfollow_is_204_twice_and_removes_the_row(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    await follows(client, ana, bob_id)

    first = await client.delete(follow_path(bob_id), headers=ana)
    second = await client.delete(follow_path(bob_id), headers=ana)

    assert (first.status_code, second.status_code) == (204, 204)
    assert (first.content, second.content) == (b"", b"")
    assert await follow_rows(connection, ana_id, bob_id) == 0


async def test_tg62_c3_unfollow_of_an_unknown_user_is_204(client: AsyncClient) -> None:
    ana, _ = await new_user(client)

    response = await client.delete(follow_path(uuid.uuid7()), headers=ana)

    assert response.status_code == 204


@pytest.mark.parametrize("state", ["suspended", "banned", "deleted"])
async def test_tg62_c2_unfollow_works_when_the_target_is_no_longer_followable(
    client: AsyncClient, connection: AsyncConnection, state: str
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    await follows(client, ana, bob_id)
    await set_state(
        connection,
        bob_id,
        status="active" if state == "deleted" else state,
        deleted=state == "deleted",
    )

    response = await client.delete(follow_path(bob_id), headers=ana)

    assert response.status_code == 204
    assert await follow_rows(connection, ana_id, bob_id) == 0


async def test_tg62_c3_the_follower_comes_from_the_session_never_from_the_request(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    _, eve_id = await new_user(client)

    response = await client.post(
        f"{follow_path(bob_id)}?follower_id={eve_id}&user_id={eve_id}",
        headers=ana,
        json={"follower_id": str(eve_id), "user_id": str(eve_id)},
    )

    assert response.status_code == 204
    assert await follow_rows(connection, ana_id, bob_id) == 1
    assert await follow_rows(connection, eve_id, bob_id) == 0


async def test_tg62_c3_unfollow_only_touches_the_session_users_own_follow(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, _ = await new_user(client)
    bob, bob_id = await new_user(client)
    _, eve_id = await new_user(client)
    await follows(client, bob, eve_id)

    response = await client.request(
        "DELETE",
        f"{follow_path(eve_id)}?follower_id={bob_id}",
        headers=ana,
        json={"follower_id": str(bob_id)},
    )

    assert response.status_code == 204
    assert await follow_rows(connection, bob_id, eve_id) == 1


# --- error codes (criterion 2) -----------------------------------------------------


async def test_tg62_c2_following_oneself_is_422_cannot_follow_self(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, ana_id = await new_user(client)

    response = await client.post(follow_path(ana_id), headers=ana)

    assert_problem(response, 422, "CANNOT_FOLLOW_SELF")


async def test_tg62_c2_following_an_unknown_user_is_404(client: AsyncClient) -> None:
    ana, _ = await new_user(client)

    response = await client.post(follow_path(uuid.uuid7()), headers=ana)

    assert_problem(response, 404, "USER_NOT_FOUND")


async def test_tg62_c2_following_a_deleted_user_is_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    await set_state(connection, bob_id, deleted=True)

    response = await client.post(follow_path(bob_id), headers=ana)

    assert_problem(response, 404, "USER_NOT_FOUND")
    assert await follow_rows(connection, ana_id, bob_id) == 0


@pytest.mark.parametrize("status", ["suspended", "banned"])
async def test_tg62_c2_following_a_suspended_or_banned_user_is_422(
    client: AsyncClient, connection: AsyncConnection, status: str
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    await set_state(connection, bob_id, status=status)

    response = await client.post(follow_path(bob_id), headers=ana)

    assert_problem(response, 422, "USER_NOT_FOLLOWABLE")
    assert await follow_rows(connection, ana_id, bob_id) == 0


@pytest.mark.parametrize("blocker", ["follower", "followed"])
async def test_tg62_c2_following_with_a_block_in_either_direction_is_422(
    client: AsyncClient, connection: AsyncConnection, blocker: str
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    pair = (ana_id, bob_id) if blocker == "follower" else (bob_id, ana_id)
    await block(connection, *pair)

    response = await client.post(follow_path(bob_id), headers=ana)

    assert_problem(response, 422, "FOLLOW_BLOCKED")
    assert await follow_rows(connection, ana_id, bob_id) == 0


@pytest.mark.parametrize("method", ["POST", "DELETE"])
async def test_tg62_c3_a_malformed_user_id_is_422_validation_error(
    client: AsyncClient, method: str
) -> None:
    ana, _ = await new_user(client)

    response = await client.request(method, follow_path("not-a-uuid"), headers=ana)

    assert_problem(response, 422, "VALIDATION_ERROR")


@pytest.mark.parametrize("path", [followers_path("not-a-uuid"), following_path("x")])
async def test_tg62_c3_a_list_of_a_malformed_user_id_is_422(
    client: AsyncClient, path: str
) -> None:
    ana, _ = await new_user(client)

    assert_problem(await client.get(path, headers=ana), 422, "VALIDATION_ERROR")


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        pytest.param({"status": "suspended"}, "ACCOUNT_SUSPENDED", id="suspended"),
        pytest.param({"status": "banned"}, "ACCOUNT_SUSPENDED", id="banned"),
        pytest.param({"deleted": True}, "ACCOUNT_DELETED", id="deleted"),
    ],
)
async def test_tg62_c3_an_unusable_session_account_is_403_on_every_endpoint(
    client: AsyncClient,
    connection: AsyncConnection,
    overrides: dict[str, Any],
    code: str,
) -> None:
    ana, ana_id = await new_user(client)
    _, bob_id = await new_user(client)
    await set_state(connection, ana_id, **overrides)
    requests = [
        ("POST", follow_path(bob_id)),
        ("DELETE", follow_path(bob_id)),
        ("GET", followers_path(bob_id)),
        ("GET", following_path(bob_id)),
        ("GET", IDS),
    ]

    for method, path in requests:
        assert_problem(await client.request(method, path, headers=ana), 403, code)
    assert await follow_rows(connection, ana_id, bob_id) == 0


# --- lists and ids (criterion 3) ---------------------------------------------------


async def test_tg62_c3_followers_and_following_have_the_documented_shape(
    client: AsyncClient,
) -> None:
    ana, ana_id = await new_user(client)
    bob, bob_id = await new_user(client)
    await follows(client, ana, bob_id)

    followers = await client.get(followers_path(bob_id), headers=ana)
    following = await client.get(following_path(ana_id), headers=bob)

    for response, expected in ((followers, ana_id), (following, bob_id)):
        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"items", "next_cursor"}
        assert body["next_cursor"] is None
        [item] = body["items"]
        assert set(item) == {
            "id",
            "display_name",
            "avatar_url",
            "followed_at",
            "is_following",
        }
        assert item["id"] == str(expected)
        assert item["display_name"] == "Ana"
        assert datetime.fromisoformat(item["followed_at"]).utcoffset() == timedelta(0)
        assert abs(
            datetime.now(UTC) - datetime.fromisoformat(item["followed_at"])
        ) < timedelta(minutes=1)


async def test_tg62_c3_is_following_is_relative_to_the_session_viewer(
    client: AsyncClient,
) -> None:
    ana, ana_id = await new_user(client)
    bob, bob_id = await new_user(client)
    eve, _ = await new_user(client)
    # Ana and Bob follow Eve; Ana follows Bob; Bob does not follow Ana.
    eve_id = await user_id_of(client, eve)
    await follows(client, ana, eve_id)
    await follows(client, bob, eve_id)
    await follows(client, ana, bob_id)

    seen_by_ana = (await client.get(followers_path(eve_id), headers=ana)).json()
    seen_by_bob = (await client.get(followers_path(eve_id), headers=bob)).json()

    by_id = {i["id"]: i["is_following"] for i in seen_by_ana["items"]}
    assert by_id == {str(ana_id): False, str(bob_id): True}
    by_id = {i["id"]: i["is_following"] for i in seen_by_bob["items"]}
    assert by_id == {str(ana_id): False, str(bob_id): False}


async def test_tg62_c3_lists_page_newest_first_by_cursor_without_gaps(
    client: AsyncClient,
) -> None:
    star, star_id = await new_user(client)
    fans = [await new_user(client) for _ in range(5)]
    for headers, _ in fans:
        await follows(client, headers, star_id)

    seen: list[str] = []
    cursor: str | None = None
    pages = 0
    while True:
        params: dict[str, Any] = {"limit": 2}
        if cursor:
            params["cursor"] = cursor
        body = (
            await client.get(followers_path(star_id), params=params, headers=star)
        ).json()
        seen += [item["id"] for item in body["items"]]
        pages += 1
        cursor = body["next_cursor"]
        if cursor is None:
            break

    assert pages == 3
    assert seen == [str(fan_id) for _, fan_id in reversed(fans)]


async def test_tg62_c3_following_pages_by_cursor_too(client: AsyncClient) -> None:
    ana, ana_id = await new_user(client)
    targets = [await new_user(client) for _ in range(3)]
    for _, target_id in targets:
        await follows(client, ana, target_id)

    first = (
        await client.get(following_path(ana_id), params={"limit": 2}, headers=ana)
    ).json()
    second = (
        await client.get(
            following_path(ana_id),
            params={"limit": 2, "cursor": first["next_cursor"]},
            headers=ana,
        )
    ).json()

    ids = [i["id"] for i in first["items"]] + [i["id"] for i in second["items"]]
    assert ids == [str(target_id) for _, target_id in reversed(targets)]
    assert second["next_cursor"] is None


@pytest.mark.parametrize("limit", [0, -1, 101, "abc"])
async def test_tg62_c3_a_limit_out_of_range_is_422_validation_error(
    client: AsyncClient, limit: int | str
) -> None:
    ana, ana_id = await new_user(client)

    for path in (followers_path(ana_id), following_path(ana_id)):
        response = await client.get(path, params={"limit": limit}, headers=ana)
        assert_problem(response, 422, "VALIDATION_ERROR")


@pytest.mark.parametrize("limit", [1, 100])
async def test_tg62_c3_the_limits_of_the_range_are_accepted(
    client: AsyncClient, limit: int
) -> None:
    ana, ana_id = await new_user(client)

    response = await client.get(
        followers_path(ana_id), params={"limit": limit}, headers=ana
    )

    assert response.status_code == 200


async def test_tg62_c3_a_cursor_the_api_did_not_issue_is_422_invalid_follow_cursor(
    client: AsyncClient,
) -> None:
    ana, ana_id = await new_user(client)

    for path in (followers_path(ana_id), following_path(ana_id)):
        response = await client.get(path, params={"cursor": "garbage"}, headers=ana)
        assert_problem(response, 422, "INVALID_FOLLOW_CURSOR")


async def test_tg62_c3_a_cursor_longer_than_256_is_422_validation_error(
    client: AsyncClient,
) -> None:
    ana, ana_id = await new_user(client)

    response = await client.get(
        followers_path(ana_id), params={"cursor": "a" * 257}, headers=ana
    )

    assert_problem(response, 422, "VALIDATION_ERROR")


async def test_tg62_c3_the_list_of_an_unknown_or_deleted_user_is_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, _ = await new_user(client)
    _, gone_id = await new_user(client)
    await set_state(connection, gone_id, deleted=True)

    for target in (uuid.uuid7(), gone_id):
        for path in (followers_path(target), following_path(target)):
            assert_problem(await client.get(path, headers=ana), 404, "USER_NOT_FOUND")


async def test_tg62_c3_the_list_of_a_suspended_user_is_visible(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, _ = await new_user(client)
    bob, bob_id = await new_user(client)
    await follows(client, ana, bob_id)
    await set_state(connection, bob_id, status="suspended")

    response = await client.get(followers_path(bob_id), headers=ana)

    assert response.status_code == 200
    assert len(response.json()["items"]) == 1


async def test_tg62_c3_lists_and_ids_leave_out_inactive_accounts(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, ana_id = await new_user(client)
    star, star_id = await new_user(client)
    suspended, suspended_id = await new_user(client)
    gone, gone_id = await new_user(client)
    kept, kept_id = await new_user(client)
    for headers in (suspended, gone, kept):
        await follows(client, headers, star_id)
    for target in (suspended_id, gone_id, kept_id):
        await follows(client, ana, target)
    await set_state(connection, suspended_id, status="banned")
    await set_state(connection, gone_id, deleted=True)

    followers = (await client.get(followers_path(star_id), headers=ana)).json()
    following = (await client.get(following_path(ana_id), headers=ana)).json()
    ids = (await client.get(IDS, headers=ana)).json()

    assert [i["id"] for i in followers["items"]] == [str(kept_id)]
    assert [i["id"] for i in following["items"]] == [str(kept_id)]
    assert ids == {"ids": [str(kept_id)]}


async def test_tg62_c3_my_following_ids_are_mine_newest_first_and_follow_changes(
    client: AsyncClient,
) -> None:
    ana, _ = await new_user(client)
    bob, bob_id = await new_user(client)
    _, eve_id = await new_user(client)
    await follows(client, ana, bob_id)
    await follows(client, ana, eve_id)
    await follows(client, bob, eve_id)

    mine = await client.get(IDS, headers=ana)
    await client.delete(follow_path(bob_id), headers=ana)
    after = await client.get(IDS, headers=ana)

    assert mine.status_code == 200
    assert mine.json() == {"ids": [str(eve_id), str(bob_id)]}
    assert after.json() == {"ids": [str(eve_id)]}


async def test_tg62_c3_a_user_with_no_follows_has_empty_ids(
    client: AsyncClient,
) -> None:
    ana, _ = await new_user(client)

    response = await client.get(IDS, headers=ana)

    assert (response.status_code, response.json()) == (200, {"ids": []})


async def test_tg62_c3_the_ids_route_is_not_taken_by_the_user_id_route(
    client: AsyncClient,
) -> None:
    # /users/{user_id} must not swallow /users/me/following/ids (or /users/me).
    ana, ana_id = await new_user(client)

    ids = await client.get(IDS, headers=ana)
    me = await client.get("/api/users/me", headers=ana)

    assert ids.status_code == 200
    assert "ids" in ids.json()
    assert me.json()["id"] == str(ana_id)
    for path in ("/api/users/me/following", "/api/users/me/followers"):
        # Not routes: "me" is no UUID, so the {user_id} routes answer 422, not 200.
        assert_problem(await client.get(path, headers=ana), 422, "VALIDATION_ERROR")


# --- public profile (criterion 3) --------------------------------------------------


async def test_tg62_c3_the_public_profile_has_counters_and_is_following(
    client: AsyncClient,
) -> None:
    ana, ana_id = await new_user(client)
    bob, bob_id = await new_user(client)
    eve, eve_id = await new_user(client)
    await follows(client, ana, bob_id)
    await follows(client, eve, bob_id)
    await follows(client, bob, eve_id)

    by_ana = (await client.get(f"/api/users/{bob_id}", headers=ana)).json()
    by_bob = (await client.get(f"/api/users/{bob_id}", headers=bob)).json()
    of_eve = (await client.get(f"/api/users/{eve_id}", headers=ana)).json()

    assert (by_ana["followers_count"], by_ana["following_count"]) == (2, 1)
    assert by_ana["is_following"] is True
    assert by_ana["id"] == str(bob_id)
    # Oneself: counters yes, relation never.
    assert (by_bob["followers_count"], by_bob["following_count"]) == (2, 1)
    assert by_bob["is_following"] is False
    assert (of_eve["followers_count"], of_eve["following_count"]) == (1, 1)
    assert of_eve["is_following"] is False


async def test_tg62_c3_the_public_profile_of_a_user_without_follows_is_zero_false(
    client: AsyncClient,
) -> None:
    ana, _ = await new_user(client)
    _, bob_id = await new_user(client)

    body = (await client.get(f"/api/users/{bob_id}", headers=ana)).json()

    assert (body["followers_count"], body["following_count"]) == (0, 0)
    assert body["is_following"] is False


async def test_tg62_c3_the_profile_counters_leave_out_inactive_accounts(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, _ = await new_user(client)
    bob, bob_id = await new_user(client)
    gone, gone_id = await new_user(client)
    away, away_id = await new_user(client)
    await follows(client, gone, bob_id)
    await follows(client, away, bob_id)
    await follows(client, bob, gone_id)
    await follows(client, bob, away_id)
    await set_state(connection, gone_id, deleted=True)
    await set_state(connection, away_id, status="suspended")

    body = (await client.get(f"/api/users/{bob_id}", headers=ana)).json()

    assert (body["followers_count"], body["following_count"]) == (0, 0)


async def test_tg62_c3_the_profile_follows_the_follow_and_the_unfollow(
    client: AsyncClient,
) -> None:
    ana, _ = await new_user(client)
    _, bob_id = await new_user(client)

    await client.post(follow_path(bob_id), headers=ana)
    followed = (await client.get(f"/api/users/{bob_id}", headers=ana)).json()
    await client.delete(follow_path(bob_id), headers=ana)
    unfollowed = (await client.get(f"/api/users/{bob_id}", headers=ana)).json()

    assert (followed["followers_count"], followed["is_following"]) == (1, True)
    assert (unfollowed["followers_count"], unfollowed["is_following"]) == (0, False)


async def test_tg62_c3_the_public_profile_keeps_its_previous_errors(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    ana, _ = await new_user(client)
    _, gone_id = await new_user(client)
    await set_state(connection, gone_id, deleted=True)

    unknown = await client.get(f"/api/users/{uuid.uuid7()}", headers=ana)
    deleted = await client.get(f"/api/users/{gone_id}", headers=ana)
    anonymous = await client.get(f"/api/users/{gone_id}")

    assert_problem(unknown, 404, "USER_NOT_FOUND")
    assert_problem(deleted, 404, "USER_NOT_FOUND")
    assert_problem(anonymous, 401, INVALID_SESSION)


# --- achievements (criterion 5) ----------------------------------------------------


def _by_code(items: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {item["code"]: item for item in items}


async def test_tg62_c5_following_and_being_followed_unlock_the_first_achievements(
    client: AsyncClient,
) -> None:
    ana, _ = await new_user(client)
    bob, bob_id = await new_user(client)
    before = _by_code((await client.get(ACHIEVEMENTS, headers=ana)).json())
    assert before["orbita_compartida"]["unlocked"] is False

    await follows(client, ana, bob_id)

    ana_items = _by_code((await client.get(ACHIEVEMENTS, headers=ana)).json())
    bob_items = _by_code((await client.get(ACHIEVEMENTS, headers=bob)).json())
    assert ana_items["orbita_compartida"]["unlocked"] is True
    assert ana_items["satellit"]["unlocked"] is False
    assert bob_items["satellit"]["unlocked"] is True
    assert bob_items["orbita_compartida"]["unlocked"] is False


async def test_tg62_c5_unfollowing_does_not_lock_an_unlocked_achievement(
    client: AsyncClient,
) -> None:
    ana, _ = await new_user(client)
    _, bob_id = await new_user(client)
    await follows(client, ana, bob_id)

    await client.delete(follow_path(bob_id), headers=ana)

    items = _by_code((await client.get(ACHIEVEMENTS, headers=ana)).json())
    assert items["orbita_compartida"]["unlocked"] is True


async def test_tg62_c5_the_followers_progress_shows_the_real_count(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    star, star_id = await new_user(client)
    fans = [await new_user(client) for _ in range(3)]
    for headers, _ in fans:
        await follows(client, headers, star_id)
    gone_headers, gone_id = fans[0]
    await set_state(connection, gone_id, deleted=True)

    items = _by_code((await client.get(ACHIEVEMENTS, headers=star)).json())

    # cumul_estellar: 100 followers; the deleted account no longer counts.
    assert (items["cumul_estellar"]["current"], items["cumul_estellar"]["goal"]) == (
        2,
        100,
    )


async def test_tg876_following_pushes_to_the_followed_unless_turned_off(
    client: AsyncClient,
) -> None:
    registry, sender = InMemoryDeviceRegistry(), FakePushSender()
    # The transport of the client is the app itself.
    app = client._transport.app  # type: ignore[attr-defined]
    app.state.push_service = PushService(registry, sender)
    follower, follower_id = await new_user(client)
    followed, followed_id = await new_user(client)
    await registry.register(followed_id, "token-followed", Platform.ANDROID)

    await client.post(follow_path(followed_id), headers=follower)

    [(tokens, notice)] = sender.calls
    assert tokens == ["token-followed"]
    assert notice.data == {"type": "new_follower", "user_id": str(follower_id)}

    off = {"categories": [], "lead_times": [], "new_followers": False}
    await client.put(
        "/api/users/me/notification-preferences", json=off, headers=followed
    )
    await client.delete(follow_path(followed_id), headers=follower)
    await client.post(follow_path(followed_id), headers=follower)

    assert len(sender.calls) == 1
