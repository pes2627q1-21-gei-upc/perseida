"""The moderation worker wired as in production, end to end (TG-81, task 4/8).

Criteria 4, 5 and 6 of the US: a post created through its repository is queued;
the worker built by ``build_moderation_worker`` takes it, asks the moderation
service (simulated with respx) and writes the verdict, or postpones it without
approving when the service is not available. With moderation off the worker
approves without calling the service.

Real PostgreSQL and real files under ``tmp_path``. The fixture removes the queued
rows and its own users, events and posts, so the database is left as it was.
"""

import json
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
from PIL import Image
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    async_sessionmaker,
    create_async_engine,
)

from app.application.moderation.worker import ModerationWorker
from app.domain.moderation.models import ContentKind
from app.domain.posts.models import Post, PostAuthor
from app.domain.users.models import User
from app.infrastructure.cache.config import RedisSettings
from app.infrastructure.cache.redis_pubsub import RedisPubSub
from app.infrastructure.events.tables import AstronomicalEventRow
from app.infrastructure.images.image_store import LocalImageStore
from app.infrastructure.moderation import dependencies as moderation_dependencies
from app.infrastructure.moderation.client import build_moderation_http
from app.infrastructure.moderation.config import ModerationSettings
from app.infrastructure.moderation.status_notifier import (
    PubSubModerationStatusNotifier,
)
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.posts.repository import SqlPostRepository
from app.infrastructure.users.repository import SqlUserRepository
from app.main import build_approval_listener, build_moderated_content
from tests.factories.events import make_event
from tests.integration.moderation_queue_cleanup import (
    queued_rows_removed,
    reviewed_rows_removed,
)
from tests.integration.test_post_repository import (  # noqa: F401
    _migrated,
    _preexisting_data_is_kept,
)

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

BASE_URL = "http://moderation.test:8000"
TEXT_URL = f"{BASE_URL}/evaluate/text"
IMAGE_URL = f"{BASE_URL}/evaluate/image"
TEXT_ALLOW = {"verdict": "allow", "category": None}
TEXT_FLAGGED = {"verdict": "flagged", "category": "synthetic-category"}
IMAGE_FLAGGED = {"verdict": "flagged", "score": 0.9}
POST_TEXT = "Publicació sintètica sobre les Perseides"
PREFIX = "modworker"
FIRST_RETRY = timedelta(seconds=5)
TOLERANCE = timedelta(seconds=3)

DELETE_OWN_ROWS = (
    text(
        "DELETE FROM posts WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text(
        "DELETE FROM user_identities WHERE user_id IN"
        " (SELECT id FROM users WHERE email LIKE :prefix)"
    ),
    text("DELETE FROM users WHERE email LIKE :prefix"),
    text("DELETE FROM astronomical_events WHERE external_id LIKE :prefix"),
)
POST_STATUS = text("SELECT moderation_status FROM posts WHERE id = :id")
QUEUED_FOR = text(
    "SELECT attempts, next_attempt_at FROM moderation_queue WHERE content_id = :id"
)
QUEUE_SIZE = text("SELECT count(*) FROM moderation_queue")


class Env:
    """Engine, sessions, the moderation HTTP client and the media root."""

    def __init__(
        self,
        engine: AsyncEngine,
        http: httpx.AsyncClient,
        media_root: Path,
        redis: Redis,
    ) -> None:
        self.engine = engine
        self.sessions = async_sessionmaker(engine, expire_on_commit=False)
        self.http = http
        self.media_root = media_root
        # TG-81 (#711): approved chat messages go out through it; posts do not.
        self.redis = redis

    def worker(self, *, enabled: bool) -> ModerationWorker:
        settings = ModerationSettings(
            moderation_url=BASE_URL, moderation_enabled=enabled
        )
        content = build_moderated_content(self.sessions)
        return moderation_dependencies.build_moderation_worker(
            settings,
            self.sessions,
            self.http,
            self.media_root,
            content=content,
            listener=build_approval_listener(self.sessions, self.redis),
            notifier=PubSubModerationStatusNotifier(content, RedisPubSub(self.redis)),
        )

    async def post(self, image_path: str | None = None) -> uuid.UUID:
        """A new post, saved through its repository (which queues it)."""
        unique = f"{PREFIX}-{uuid.uuid4().hex}"
        user = await SqlUserRepository(self.sessions).add(
            User.create(
                google_sub=f"sub-{unique}",
                email=f"{unique}@example.test",
                display_name="Ada",
            )
        )
        event = make_event(datetime.now(UTC) + timedelta(days=1))
        async with self.sessions() as session:
            session.add(
                AstronomicalEventRow(
                    id=event.id,
                    source="catalog",
                    external_id=f"{PREFIX}-{event.id}",
                    title=event.title,
                    summary=event.summary,
                    category=event.category.value,
                    starts_at=event.starts_at,
                    ends_at=event.ends_at,
                    latitude=None,
                    longitude=None,
                    source_url=event.source_url,
                )
            )
            await session.commit()
        post = Post.create(
            event_id=event.id,
            author=PostAuthor(id=user.id, name=user.display_name),
            text=POST_TEXT,
            image_path=image_path,
        )
        return (await SqlPostRepository(self.sessions).create(post)).id

    async def status(self, post_id: uuid.UUID) -> str:
        async with self.engine.connect() as connection:
            return str(await connection.scalar(POST_STATUS, {"id": post_id}))

    async def queued(self, post_id: uuid.UUID) -> list[tuple[int, datetime]]:
        async with self.engine.connect() as connection:
            rows = await connection.execute(QUEUED_FOR, {"id": post_id})
        return [(row[0], row[1]) for row in rows]


@pytest.fixture
async def env(_migrated: None, tmp_path: Path) -> AsyncIterator[Env]:  # noqa: F811
    engine = create_async_engine(DatabaseSettings().database_url)
    # Lazy: a post reaches Redis only with the frame that tells its author the
    # verdict (TG-81, #712), best effort, so these tests do not need REDIS_HOST.
    redis = Redis.from_url(RedisSettings().redis_url, decode_responses=True)
    try:
        # The worker takes the oldest item due: another row would be taken first.
        async with engine.connect() as connection:
            queued = await connection.scalar(QUEUE_SIZE)
        assert queued == 0, (
            f"moderation_queue must be empty before these tests, it has {queued} rows"
        )
        async with (
            queued_rows_removed(ContentKind.POST.value),
            reviewed_rows_removed(),
            build_moderation_http() as http,
        ):
            yield Env(engine, http, tmp_path, redis)
    finally:
        await redis.aclose()
        async with engine.begin() as connection:
            for statement in DELETE_OWN_ROWS:
                await connection.execute(statement, {"prefix": f"{PREFIX}-%"})
        await engine.dispose()


@pytest.fixture
def service() -> Iterator[respx.MockRouter]:
    # Any request that no route expects fails the test.
    with respx.mock(base_url=BASE_URL, assert_all_called=False) as router:
        yield router


def _photo() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (32, 24), (20, 40, 90)).save(buffer, format="JPEG")
    return buffer.getvalue()


def _sent_text(route: respx.Route) -> Any:
    return json.loads(route.calls.last.request.content)["text"]


async def test_tg81_c4_enabled_approves_an_allowed_post_and_empties_its_queue(
    env: Env, service: respx.MockRouter
) -> None:
    # TG-81 criteri 4
    route = service.post("/evaluate/text").respond(json=TEXT_ALLOW)
    post_id = await env.post()

    assert await env.worker(enabled=True).process_next() is True

    assert await env.status(post_id) == "approved"
    assert route.call_count == 1
    assert _sent_text(route) == POST_TEXT
    assert await env.queued(post_id) == []


async def test_tg81_c5_enabled_sends_a_flagged_post_to_review(
    env: Env, service: respx.MockRouter
) -> None:
    # TG-81 criteri 5
    service.post("/evaluate/text").respond(json=TEXT_FLAGGED)
    post_id = await env.post()

    assert await env.worker(enabled=True).process_next() is True

    assert await env.status(post_id) == "in_review"
    assert await env.queued(post_id) == []


@pytest.mark.parametrize(
    "failure",
    [httpx.Response(503), httpx.ConnectTimeout("synthetic timeout")],
    ids=["503", "timeout"],
)
async def test_tg81_c6_enabled_keeps_the_post_pending_when_the_service_fails(
    env: Env, service: respx.MockRouter, failure: httpx.Response | Exception
) -> None:
    # TG-81 criteri 6: fail-closed; the item waits 5 s for its second try.
    service.post("/evaluate/text").mock(side_effect=[failure])
    post_id = await env.post()

    before = datetime.now(UTC)
    assert await env.worker(enabled=True).process_next() is True
    after = datetime.now(UTC)

    assert await env.status(post_id) == "pending"
    [(attempts, next_attempt_at)] = await env.queued(post_id)
    assert attempts == 1
    assert before + FIRST_RETRY - TOLERANCE <= next_attempt_at
    assert next_attempt_at <= after + FIRST_RETRY + TOLERANCE


async def test_tg81_c5_enabled_sends_the_stored_image_and_reviews_a_flagged_one(
    env: Env, service: respx.MockRouter
) -> None:
    # TG-81 criteris 4 i 5: the text is allowed, the image is not.
    image_path = await LocalImageStore(env.media_root).save(_photo())
    service.post("/evaluate/text").respond(json=TEXT_ALLOW)
    image_route = service.post("/evaluate/image").respond(json=IMAGE_FLAGGED)
    post_id = await env.post(image_path=image_path)

    assert await env.worker(enabled=True).process_next() is True

    assert image_route.call_count == 1
    sent = image_route.calls.last.request.content
    assert sent == (env.media_root / image_path).read_bytes()
    assert await env.status(post_id) == "in_review"
    assert await env.queued(post_id) == []


async def test_tg81_disabled_approves_without_calling_the_service(
    env: Env, service: respx.MockRouter
) -> None:
    # TG-81 MODERATION_ENABLED: false approves what is queued.
    text_route = service.post("/evaluate/text").respond(json=TEXT_FLAGGED)
    image_route = service.post("/evaluate/image").respond(json=IMAGE_FLAGGED)
    image_path = await LocalImageStore(env.media_root).save(_photo())
    post_id = await env.post(image_path=image_path)

    assert await env.worker(enabled=False).process_next() is True

    assert await env.status(post_id) == "approved"
    assert text_route.call_count == 0
    assert image_route.call_count == 0
    assert len(service.calls) == 0
    assert await env.queued(post_id) == []
