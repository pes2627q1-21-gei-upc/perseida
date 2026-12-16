"""24-hour stories API with PostgreSQL and Redis for real (TG-68, task TG-841).

Criteris 1, 2, 4, 5, 7, 8 i 12. Only Google is simulated (respx + a throwaway RSA
key). The images go to ``MEDIA_ROOT`` on ``tmp_path`` (folder ``stories``), and the
whole test runs inside a transaction that is rolled back. The service clock is the
real one: an expired story is made by moving its dates back in the database.

Contract: ``POST /api/events/{id}/stories`` (multipart ``image``) -> 201
``StoryResponse``; ``GET /api/events/{id}/stories`` -> 200 ``{"stories": [...]}``;
``DELETE /api/stories/{id}`` -> 204.
"""

import os
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from PIL import Image
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import INVALID_SESSION
from app.application.shared.error_codes import FORBIDDEN, RATE_LIMITED
from app.domain.shared.images import IMAGE_MAX_BYTES, IMAGE_TOO_LARGE, INVALID_IMAGE
from app.domain.stories.errors import STORY_NOT_FOUND
from app.infrastructure.auth.google_verifier import (
    GOOGLE_CERTS_URL,
    GoogleJwksVerifier,
)
from app.infrastructure.auth.jwt_codec import JwtTokenCodec
from app.infrastructure.auth.redis_session_store import RedisSessionStore
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.stories.dependencies import get_stories_settings
from app.infrastructure.users.account_gateway import UserAccountGateway
from app.infrastructure.users.dependencies import build_user_service
from app.main import create_app
from tests.factories.google import CLIENT_ID, KEY, jwk, token
from tests.integration.isolation import row_counts

pytestmark = pytest.mark.skipif(
    not (os.getenv("POSTGRES_HOST") and os.getenv("REDIS_HOST")),
    reason="PostgreSQL and Redis integration test requires their hosts",
)

PROBLEM_JSON = "application/problem+json"
SECRET = "s" * 40
CREATE_LIMIT = 10
LIFETIME = timedelta(hours=24)


@pytest.fixture(scope="module", autouse=True)
def _preexisting_data_is_kept() -> Iterator[None]:
    before = row_counts()
    yield
    assert row_counts() == before


@pytest.fixture
def media_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    """The stories settings read from the environment: media on ``tmp_path``."""
    monkeypatch.setenv("MEDIA_ROOT", str(tmp_path))
    monkeypatch.setenv("STORIES_CREATE_RATE_LIMIT", str(CREATE_LIMIT))
    monkeypatch.setenv("STORIES_CREATE_RATE_LIMIT_WINDOW_SECONDS", "60")
    get_stories_settings.cache_clear()
    yield tmp_path
    get_stories_settings.cache_clear()


@pytest.fixture
def google_certs() -> Iterator[respx.Route]:
    with respx.mock(assert_all_called=False) as mock:
        yield mock.get(GOOGLE_CERTS_URL).respond(json={"keys": [jwk(KEY, "k1")]})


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
    # Each commit of the code under test becomes a savepoint of the transaction.
    return async_sessionmaker(
        bind=connection,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )


@pytest.fixture
async def app(
    google_certs: respx.Route,
    factory: async_sessionmaker[AsyncSession],
    redis: Redis,
    media_root: Path,
) -> AsyncIterator[FastAPI]:
    users = build_user_service(factory)
    async with httpx.AsyncClient() as google:
        app: FastAPI = create_app()
        app.state.session_factory = factory
        app.state.redis = redis
        app.state.user_service = users
        app.state.auth_service = AuthService(
            GoogleJwksVerifier(google, [CLIENT_ID]),
            JwtTokenCodec(SECRET),
            RedisSessionStore(redis, RedisPubSub(redis)),
            UserAccountGateway(users),
            SessionDurations(access_seconds=900, refresh_seconds=2_592_000),
        )
        yield app


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http


class Account:
    """A user created through the real login."""

    def __init__(self, user_id: uuid.UUID, headers: dict[str, str], email: str) -> None:
        self.id = user_id
        self.headers = headers
        self.email = email


async def login(
    client: AsyncClient, connection: AsyncConnection, name: str = "Laia"
) -> Account:
    sub = f"it-stories-{uuid.uuid4().hex}"
    email = f"{sub}@example.test"
    response = await client.post(
        "/api/auth/google", json={"id_token": token(sub=sub, email=email, name=name)}
    )
    assert response.status_code == 200, response.text
    tokens: dict[str, Any] = response.json()
    row = await connection.execute(
        text("SELECT id FROM users WHERE email = :email"), {"email": email}
    )
    return Account(
        row.scalar_one(), {"Authorization": f"Bearer {tokens['access_token']}"}, email
    )


async def insert_event(connection: AsyncConnection) -> uuid.UUID:
    now = datetime.now(UTC)
    result = await connection.execute(
        text(
            "INSERT INTO astronomical_events"
            " (source, external_id, title, summary, category, starts_at, ends_at)"
            " VALUES ('catalog', :external_id, 'Geminides', 'Pluja d''estels',"
            " 'meteor_shower', :starts_at, :ends_at) RETURNING id"
        ),
        {
            "external_id": f"it-stories-{uuid.uuid4().hex}",
            "starts_at": now,
            "ends_at": now + timedelta(days=3),
        },
    )
    event_id: uuid.UUID = result.scalar_one()
    return event_id


def photo() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (32, 24), (20, 40, 90)).save(buffer, format="JPEG")
    return buffer.getvalue()


def stories_of(event_id: uuid.UUID | str) -> str:
    return f"/api/events/{event_id}/stories"


def image_part(data: bytes) -> dict[str, tuple[str, bytes, str]]:
    return {"image": ("cel.jpg", data, "image/jpeg")}


async def publish(
    client: AsyncClient, account: Account, event_id: uuid.UUID
) -> dict[str, Any]:
    response = await client.post(
        stories_of(event_id), files=image_part(photo()), headers=account.headers
    )
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


async def stored(connection: AsyncConnection, story_id: str) -> dict[str, Any] | None:
    result = await connection.execute(
        text(
            "SELECT event_id, user_id, image_path, created_at, expires_at, status"
            " FROM event_stories WHERE id = :id"
        ),
        {"id": uuid.UUID(story_id)},
    )
    row = result.mappings().one_or_none()
    return None if row is None else dict(row)


async def set_status(connection: AsyncConnection, story_id: str, status: str) -> None:
    await connection.execute(
        text("UPDATE event_stories SET status = :status WHERE id = :id"),
        {"status": status, "id": uuid.UUID(story_id)},
    )


async def expire(connection: AsyncConnection, story_id: str) -> None:
    """Move the story 25 hours back: it expired one hour ago."""
    await connection.execute(
        text(
            "UPDATE event_stories SET created_at = now() - interval '25 hours',"
            " expires_at = now() - interval '1 hour' WHERE id = :id"
        ),
        {"id": uuid.UUID(story_id)},
    )


def file_of(media_root: Path, image_url: str) -> Path:
    assert image_url.startswith("/media/stories/")
    return media_root / image_url.removeprefix("/media/")


def assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


# --- criteri 12: sessió obligatòria ------------------------------------------------

ANY_ID = "0198a000-0000-7000-8000-000000006801"


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", stories_of(ANY_ID)),
        ("GET", stories_of(ANY_ID)),
        ("DELETE", f"/api/stories/{ANY_ID}"),
    ],
    ids=["create", "list", "delete"],
)
async def test_tg841_every_story_endpoint_requires_a_session(
    client: AsyncClient, method: str, path: str
) -> None:
    files = image_part(photo()) if method == "POST" else None
    response = await client.request(method, path, files=files)

    assert_problem(response, 401, INVALID_SESSION)


# --- criteris 1, 2 i 5: publicar ---------------------------------------------------


async def test_tg841_a_story_is_published_pending_for_24_hours_with_its_file(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection, name="Laia")
    event_id = await insert_event(connection)

    body = await publish(client, author, event_id)

    assert set(body) == {
        "id",
        "image_url",
        "author",
        "created_at",
        "expires_at",
        "status",
    }
    assert body["author"] == {"id": str(author.id), "name": "Laia"}
    assert body["status"] == "pending"
    created = datetime.fromisoformat(body["created_at"])
    assert datetime.fromisoformat(body["expires_at"]) - created == LIFETIME
    assert file_of(media_root, body["image_url"]).is_file()
    row = await stored(connection, body["id"])
    assert row is not None
    assert row["event_id"] == event_id
    assert row["user_id"] == author.id
    assert row["status"] == "pending"
    assert f"/media/{row['image_path']}" == body["image_url"]
    assert row["expires_at"] - row["created_at"] == LIFETIME
    assert author.email not in str(body)


async def test_tg841_publishing_on_an_unknown_event_is_404(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection)

    response = await client.post(
        stories_of(uuid.uuid7()), files=image_part(photo()), headers=author.headers
    )

    assert_problem(response, 404, "EVENT_NOT_FOUND")
    assert not (media_root / "stories").exists()


async def test_tg841_a_file_that_is_not_an_image_is_422_and_nothing_is_kept(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection)
    event_id = await insert_event(connection)

    response = await client.post(
        stories_of(event_id),
        files={"image": ("notes.txt", b"no soc una imatge", "text/plain")},
        headers=author.headers,
    )

    assert_problem(response, 422, INVALID_IMAGE)
    count = await connection.scalar(
        text("SELECT count(*) FROM event_stories WHERE event_id = :event"),
        {"event": event_id},
    )
    assert count == 0
    assert list(media_root.rglob("*.*")) == []


async def test_tg841_an_image_over_5_mb_is_413(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection)
    event_id = await insert_event(connection)

    response = await client.post(
        stories_of(event_id),
        files=image_part(b"x" * (IMAGE_MAX_BYTES + 1)),
        headers=author.headers,
    )

    assert_problem(response, 413, IMAGE_TOO_LARGE)
    assert list(media_root.rglob("*.*")) == []


async def test_tg841_the_eleventh_publication_in_a_minute_is_429(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await login(client, connection)
    event_id = await insert_event(connection)
    for _ in range(CREATE_LIMIT):
        await publish(client, author, event_id)

    response = await client.post(
        stories_of(event_id), files=image_part(photo()), headers=author.headers
    )

    assert_problem(response, 429, RATE_LIMITED)
    count = await connection.scalar(
        text("SELECT count(*) FROM event_stories WHERE user_id = :user"),
        {"user": author.id},
    )
    assert count == CREATE_LIMIT


# --- criteris 4 i 7: llistar -------------------------------------------------------


async def test_tg841_the_author_sees_her_pending_story_and_someone_else_does_not(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await login(client, connection)
    viewer = await login(client, connection)
    event_id = await insert_event(connection)
    story = await publish(client, author, event_id)

    own = await client.get(stories_of(event_id), headers=author.headers)
    others = await client.get(stories_of(event_id), headers=viewer.headers)

    assert own.status_code == 200, own.text
    assert own.json() == {"stories": [story]}
    assert others.status_code == 200, others.text
    assert others.json() == {"stories": []}


async def test_tg841_an_approved_story_is_seen_by_everyone_newest_first(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await login(client, connection)
    viewer = await login(client, connection)
    event_id = await insert_event(connection)
    older = await publish(client, author, event_id)
    newer = await publish(client, author, event_id)
    for story in (older, newer):
        await set_status(connection, story["id"], "approved")

    response = await client.get(stories_of(event_id), headers=viewer.headers)

    assert response.status_code == 200, response.text
    listed = response.json()["stories"]
    assert [s["id"] for s in listed] == [newer["id"], older["id"]]
    assert {s["status"] for s in listed} == {"approved"}


async def test_tg841_listing_the_stories_of_an_unknown_event_is_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    viewer = await login(client, connection)

    response = await client.get(stories_of(uuid.uuid7()), headers=viewer.headers)

    assert_problem(response, 404, "EVENT_NOT_FOUND")


# --- criteri 8: esborrar -----------------------------------------------------------


async def test_tg841_the_author_deletes_her_story_and_its_file(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection)
    event_id = await insert_event(connection)
    story = await publish(client, author, event_id)

    response = await client.delete(
        f"/api/stories/{story['id']}", headers=author.headers
    )

    assert response.status_code == 204, response.text
    assert response.content == b""
    assert await stored(connection, story["id"]) is None
    assert not file_of(media_root, story["image_url"]).exists()
    listed = await client.get(stories_of(event_id), headers=author.headers)
    assert listed.json() == {"stories": []}


async def test_tg841_deleting_the_story_of_someone_else_is_403(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection)
    other = await login(client, connection)
    event_id = await insert_event(connection)
    story = await publish(client, author, event_id)
    await set_status(connection, story["id"], "approved")

    response = await client.delete(f"/api/stories/{story['id']}", headers=other.headers)

    assert_problem(response, 403, FORBIDDEN)
    assert await stored(connection, story["id"]) is not None
    assert file_of(media_root, story["image_url"]).is_file()


async def test_tg841_deleting_a_story_that_does_not_exist_is_404(
    client: AsyncClient, connection: AsyncConnection
) -> None:
    author = await login(client, connection)

    response = await client.delete(
        f"/api/stories/{uuid.uuid7()}", headers=author.headers
    )

    assert_problem(response, 404, STORY_NOT_FOUND)


# --- criteris 2 i 7: una publicació caducada ---------------------------------------


async def test_tg841_an_expired_story_is_not_listed_nor_can_be_deleted(
    client: AsyncClient, connection: AsyncConnection, media_root: Path
) -> None:
    author = await login(client, connection)
    event_id = await insert_event(connection)
    story = await publish(client, author, event_id)
    await set_status(connection, story["id"], "approved")
    await expire(connection, story["id"])

    listed = await client.get(stories_of(event_id), headers=author.headers)
    deleted = await client.delete(f"/api/stories/{story['id']}", headers=author.headers)

    assert listed.status_code == 200, listed.text
    assert listed.json() == {"stories": []}
    assert_problem(deleted, 404, STORY_NOT_FOUND)
    # The purge (TG-840) removes it, not the API.
    assert await stored(connection, story["id"]) is not None
    assert file_of(media_root, story["image_url"]).is_file()
