"""Posts API (TG-66, tasca 787): last-write-wins on PATCH and DELETE with
``client_updated_at``, and an idempotent POST with ``client_id``.

Service wired with in-memory fakes (the fake repository applies the conditional
write of the SQL one); the real auth flow and error handlers.
"""

import uuid
from datetime import timedelta

import pytest
from httpx import Response

from app.domain.posts.errors import POST_FORBIDDEN, POST_NOT_FOUND
from app.main import create_app
from tests.fakes.posts import FakePostRepository, FakeRateLimiter
from tests.integration.problem_check import PROBLEM_MEDIA_TYPE, REQUIRED_FIELDS
from tests.unit.infrastructure.posts.test_posts_router import (
    EVENT,
    ME,
    NOW,
    OTHER,
    UNKNOWN_ID,
    _assert_problem,
    _client,
    _post,
)

POST_RESPONSE_FIELDS = {
    "id",
    "author",
    "text",
    "created_at",
    "edited_at",
    "image_url",
    # TG-859: optional event tag, likes, and comments counters
    "event",
    "likes_count",
    "liked_by_me",
    "comments_count",
    "votes_count",
    "voted_by_me",
    # TG-81 (#712): the state of the post and, for its author, her pending edit
    "moderation_status",
    "pending_revision",
}


def _iso(minutes: int) -> str:
    return (NOW + timedelta(minutes=minutes)).isoformat()


def _assert_stale(response: Response) -> dict[str, object]:
    assert response.status_code == 409, response.text
    assert response.headers["content-type"].startswith(PROBLEM_MEDIA_TYPE)
    body = response.json()
    assert all(field in body for field in REQUIRED_FIELDS), body
    assert body["status"] == 409
    assert body["code"] == "STALE_WRITE"
    current: dict[str, object] = body["current"]
    return current


# --- PATCH ----------------------------------------------------------------------


async def test_tg66_patch_with_a_newer_client_time_is_applied() -> None:
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "Després", "client_updated_at": _iso(5)},
            headers=auth,
        )

    assert response.status_code == 200, response.text
    assert response.json()["text"] == "Després"
    # The edit is not published yet: edited_at moves only when it is (TG-81).
    assert response.json()["edited_at"] is None
    assert repo.posts[post.id].updated_at == NOW + timedelta(minutes=5)


async def test_tg66_patch_with_an_older_client_time_is_409_with_the_current_post() -> (
    None
):
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        newer = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "La més nova", "client_updated_at": _iso(10)},
            headers=auth,
        )
        stale = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "La més antiga", "client_updated_at": _iso(5)},
            headers=auth,
        )

    current = _assert_stale(stale)
    assert set(current) == POST_RESPONSE_FIELDS
    assert current == newer.json()
    assert repo.posts[post.id].text == "La més nova"


async def test_tg66_patch_without_client_time_works_as_before() -> None:
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}", json={"text": "Després"}, headers=auth
        )

    assert response.status_code == 200
    assert repo.posts[post.id].text == "Després"


async def test_tg66_patch_with_a_client_time_without_zone_is_422() -> None:
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "Després", "client_updated_at": "2026-11-17T10:05:00"},
            headers=auth,
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert repo.posts[post.id] == post


async def test_tg66_patch_of_another_author_is_403_before_last_write_wins() -> None:
    post = _post(OTHER, "De Bob")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "Meu", "client_updated_at": _iso(-60)},
            headers=auth,
        )

    _assert_problem(response, 403, POST_FORBIDDEN)


async def test_tg66_patch_over_the_write_limit_is_429_before_last_write_wins() -> None:
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo, limiter=FakeRateLimiter(allowed=False)):
        response = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "Després", "client_updated_at": _iso(-60)},
            headers=auth,
        )

    _assert_problem(response, 429, "RATE_LIMITED")


# --- DELETE ---------------------------------------------------------------------


async def test_tg66_delete_with_a_newer_client_time_is_204() -> None:
    post = _post(ME)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.delete(
            f"/api/posts/{post.id}",
            params={"client_updated_at": _iso(5)},
            headers=auth,
        )

    assert response.status_code == 204
    assert repo.posts == {}


async def test_tg66_delete_with_an_older_client_time_is_409_with_the_current_post() -> (
    None
):
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        newer = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "Editat després", "client_updated_at": _iso(10)},
            headers=auth,
        )
        stale = await client.delete(
            f"/api/posts/{post.id}",
            params={"client_updated_at": _iso(5)},
            headers=auth,
        )

    current = _assert_stale(stale)
    assert current == newer.json()
    assert post.id in repo.posts


async def test_tg66_delete_with_a_client_time_without_zone_is_422() -> None:
    post = _post(ME)
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.delete(
            f"/api/posts/{post.id}",
            params={"client_updated_at": "2026-11-17T10:05:00"},
            headers=auth,
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert post.id in repo.posts


async def test_tg66_delete_of_an_unknown_post_is_404_before_last_write_wins() -> None:
    async for client, auth in _client(FakePostRepository()):
        response = await client.delete(
            f"/api/posts/{UNKNOWN_ID}",
            params={"client_updated_at": _iso(-60)},
            headers=auth,
        )

    _assert_problem(response, 404, POST_NOT_FOUND)


# --- POST with client_id --------------------------------------------------------


async def test_tg66_a_repeated_post_with_its_client_id_is_201_with_the_same_post() -> (
    None
):
    repo = FakePostRepository()
    client_id = str(uuid.uuid4())
    async for client, auth in _client(repo):
        first = await client.post(
            f"/api/events/{EVENT.id}/posts",
            json={"text": "Hola", "client_id": client_id},
            headers=auth,
        )
        second = await client.post(
            f"/api/events/{EVENT.id}/posts",
            json={"text": "Hola", "client_id": client_id},
            headers=auth,
        )

    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text
    assert second.json()["id"] == first.json()["id"]
    assert len(repo.posts) == 1


async def test_tg66_the_client_id_is_not_in_the_response() -> None:
    async for client, auth in _client(FakePostRepository()):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts",
            json={"text": "Hola", "client_id": str(uuid.uuid4())},
            headers=auth,
        )

    assert response.status_code == 201, response.text
    assert set(response.json()) == POST_RESPONSE_FIELDS


async def test_tg66_a_client_id_that_is_not_a_uuid_is_422() -> None:
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts",
            json={"text": "Hola", "client_id": "no-és-un-uuid"},
            headers=auth,
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert repo.posts == {}


# --- OpenAPI --------------------------------------------------------------------


@pytest.mark.parametrize("method", ["patch", "delete"])
def test_tg66_the_stale_write_conflict_is_documented(method: str) -> None:
    responses = create_app().openapi()["paths"]["/api/posts/{post_id}"][method][
        "responses"
    ]

    assert set(responses["409"]["content"]) == {"application/problem+json"}
    assert "STALE_WRITE" in responses["409"]["description"]


def test_tg66_the_client_updated_at_of_delete_is_an_optional_query_parameter() -> None:
    operation = create_app().openapi()["paths"]["/api/posts/{post_id}"]["delete"]

    parameters = {p["name"]: p for p in operation["parameters"]}
    assert parameters["client_updated_at"]["in"] == "query"
    assert parameters["client_updated_at"]["required"] is False


# --- separate bodies: each write only takes its own new field -------------------


async def test_tg66_a_post_with_client_updated_at_is_422() -> None:
    # Decisió de Raquel (04/12/2026): cossos separats del POST i del PATCH.
    repo = FakePostRepository()
    async for client, auth in _client(repo):
        response = await client.post(
            f"/api/events/{EVENT.id}/posts",
            json={"text": "Hola", "client_updated_at": _iso(5)},
            headers=auth,
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert repo.posts == {}


async def test_tg66_a_patch_with_client_id_is_422() -> None:
    # Decisió de Raquel (04/12/2026): cossos separats del POST i del PATCH.
    post = _post(ME, "Abans")
    repo = FakePostRepository([post])
    async for client, auth in _client(repo):
        response = await client.patch(
            f"/api/posts/{post.id}",
            json={"text": "Després", "client_id": str(uuid.uuid4())},
            headers=auth,
        )

    _assert_problem(response, 422, "VALIDATION_ERROR")
    assert repo.posts[post.id] == post
