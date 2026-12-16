"""Vote for the best photo of an event (TG-67): PUT/DELETE
/api/events/{id}/photo-vote, GET /api/events/{id}/best-photo and the votes of each
post in the list. Services wired with in-memory fakes; the real auth flow."""

import uuid
from datetime import timedelta

import pytest
from httpx import Response

from app.application.auth.errors import INVALID_SESSION
from app.domain.posts.errors import (
    PHOTO_VOTE_NO_IMAGE,
    PHOTO_VOTE_OWN_POST,
    POST_NOT_FOUND,
)
from app.domain.posts.models import Post, PostAuthor
from app.domain.posts.votes import PhotoVote
from app.domain.shared.moderation import ModerationStatus
from app.domain.users.models import User
from app.infrastructure.posts.dependencies import get_photo_vote_notifier
from tests.fakes.posts import FakePhotoVoteRepository, FakePostRepository
from tests.unit.infrastructure.posts.test_posts_router import (
    EVENT,
    ME,
    NOW,
    OTHER,
    UNKNOWN_ID,
    _client,
)

PROBLEM_JSON = "application/problem+json"


def _photo(author: User, minutes: int = 0, image: bool = True) -> Post:
    # Approved by moderation (TG-81): everybody sees it.
    return Post.create(
        event_id=EVENT.id,
        author=PostAuthor(id=author.id, name=author.display_name),
        text="Perseids",
        image_path=f"posts/{uuid.uuid7()}.jpg" if image else None,
        now=NOW + timedelta(minutes=minutes),
    ).model_copy(update={"moderation_status": ModerationStatus.APPROVED})


def _assert_problem(response: Response, status: int, code: str) -> None:
    assert response.status_code == status
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json()["code"] == code


def _vote(user: User, post: Post) -> PhotoVote:
    return PhotoVote(event_id=EVENT.id, user_id=user.id, post_id=post.id, voted_at=NOW)


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("PUT", f"/api/events/{EVENT.id}/photo-vote", {"post_id": str(UNKNOWN_ID)}),
        ("DELETE", f"/api/events/{EVENT.id}/photo-vote", None),
        ("GET", f"/api/events/{EVENT.id}/best-photo", None),
    ],
    ids=["vote", "withdraw", "best"],
)
async def test_tg67_vote_endpoints_without_a_session_are_401(
    method: str, path: str, body: dict[str, str] | None
) -> None:
    async for client, _ in _client(FakePostRepository()):
        response = await client.request(method, path, json=body)

    _assert_problem(response, 401, INVALID_SESSION)


async def test_tg67_voting_a_photo_is_204_and_the_list_shows_the_vote() -> None:
    photo = _photo(OTHER)
    posts = FakePostRepository([photo])
    votes = FakePhotoVoteRepository(posts)
    async for client, auth in _client(posts, votes=votes):
        put = await client.put(
            f"/api/events/{EVENT.id}/photo-vote",
            json={"post_id": str(photo.id)},
            headers=auth,
        )
        listed = await client.get(f"/api/events/{EVENT.id}/posts", headers=auth)

    assert put.status_code == 204
    assert votes.votes[(EVENT.id, ME.id)].post_id == photo.id
    [item] = listed.json()["items"]
    assert (item["votes_count"], item["voted_by_me"]) == (1, True)


async def test_tg67_the_voter_comes_from_the_session_never_from_the_body() -> None:
    photo = _photo(OTHER)
    posts = FakePostRepository([photo])
    async for client, auth in _client(posts):
        response = await client.put(
            f"/api/events/{EVENT.id}/photo-vote",
            json={"post_id": str(photo.id), "user_id": str(OTHER.id)},
            headers=auth,
        )

    assert response.status_code == 422


async def test_tg67_the_list_shows_votes_of_others_without_marking_them_mine() -> None:
    photo = _photo(OTHER)
    text_only = _photo(OTHER, minutes=1, image=False)
    posts = FakePostRepository([photo, text_only])
    votes = FakePhotoVoteRepository(posts)
    await votes.cast(_vote(OTHER, photo))
    async for client, auth in _client(posts, votes=votes):
        listed = await client.get(f"/api/events/{EVENT.id}/posts", headers=auth)

    counts = {
        item["id"]: (item["votes_count"], item["voted_by_me"])
        for item in listed.json()["items"]
    }
    assert counts == {str(photo.id): (1, False), str(text_only.id): (0, False)}


async def test_tg67_voting_my_own_photo_is_422() -> None:
    photo = _photo(ME)
    posts = FakePostRepository([photo])
    async for client, auth in _client(posts):
        response = await client.put(
            f"/api/events/{EVENT.id}/photo-vote",
            json={"post_id": str(photo.id)},
            headers=auth,
        )

    _assert_problem(response, 422, PHOTO_VOTE_OWN_POST)


async def test_tg67_voting_a_post_without_photo_is_422() -> None:
    post = _photo(OTHER, image=False)
    async for client, auth in _client(FakePostRepository([post])):
        response = await client.put(
            f"/api/events/{EVENT.id}/photo-vote",
            json={"post_id": str(post.id)},
            headers=auth,
        )

    _assert_problem(response, 422, PHOTO_VOTE_NO_IMAGE)


async def test_tg67_voting_a_post_that_does_not_exist_is_404() -> None:
    async for client, auth in _client(FakePostRepository()):
        response = await client.put(
            f"/api/events/{EVENT.id}/photo-vote",
            json={"post_id": str(UNKNOWN_ID)},
            headers=auth,
        )

    _assert_problem(response, 404, POST_NOT_FOUND)


@pytest.mark.parametrize(
    ("method", "suffix", "body"),
    [
        ("PUT", "photo-vote", {"post_id": str(UNKNOWN_ID)}),
        ("DELETE", "photo-vote", None),
        ("GET", "best-photo", None),
    ],
    ids=["vote", "withdraw", "best"],
)
async def test_tg67_an_event_that_does_not_exist_is_404(
    method: str, suffix: str, body: dict[str, str] | None
) -> None:
    async for client, auth in _client(FakePostRepository()):
        response = await client.request(
            method, f"/api/events/{UNKNOWN_ID}/{suffix}", json=body, headers=auth
        )

    _assert_problem(response, 404, "EVENT_NOT_FOUND")


async def test_tg67_withdrawing_the_vote_is_204() -> None:
    photo = _photo(OTHER)
    posts = FakePostRepository([photo])
    votes = FakePhotoVoteRepository(posts)
    await votes.cast(_vote(ME, photo))
    async for client, auth in _client(posts, votes=votes):
        response = await client.delete(
            f"/api/events/{EVENT.id}/photo-vote", headers=auth
        )

    assert response.status_code == 204
    assert votes.votes == {}


async def test_tg67_the_best_photo_comes_with_its_votes() -> None:
    first = _photo(OTHER)
    second = _photo(OTHER, minutes=5)
    posts = FakePostRepository([first, second])
    votes = FakePhotoVoteRepository(posts)
    await votes.cast(_vote(ME, second))
    async for client, auth in _client(posts, votes=votes):
        response = await client.get(f"/api/events/{EVENT.id}/best-photo", headers=auth)

    assert response.status_code == 200
    post = response.json()["post"]
    assert post["id"] == str(second.id)
    assert post["image_url"] == f"/media/{second.image_path}"
    assert (post["votes_count"], post["voted_by_me"]) == (1, True)


async def test_tg67_without_votes_there_is_no_best_photo() -> None:
    async for client, auth in _client(FakePostRepository([_photo(OTHER)])):
        response = await client.get(f"/api/events/{EVENT.id}/best-photo", headers=auth)

    assert response.status_code == 200
    assert response.json() == {"post": None}


async def test_tg67_an_edited_photo_keeps_its_votes_in_the_answer() -> None:
    photo = _photo(ME)
    posts = FakePostRepository([photo])
    votes = FakePhotoVoteRepository(posts)
    await votes.cast(_vote(OTHER, photo))
    async for client, auth in _client(posts, votes=votes):
        response = await client.patch(
            f"/api/posts/{photo.id}", json={"text": "Perseids!"}, headers=auth
        )

    assert response.status_code == 200
    body = response.json()
    assert (body["votes_count"], body["voted_by_me"]) == (1, False)


# --- the notice to the author (TG-877) ----------------------------------------------


class SpyPhotoVoteNotifier:
    def __init__(self) -> None:
        self.calls: list[tuple[uuid.UUID, uuid.UUID, uuid.UUID]] = []

    async def new_vote(
        self, voter_id: uuid.UUID, author_id: uuid.UUID, event_id: uuid.UUID
    ) -> None:
        self.calls.append((voter_id, author_id, event_id))


async def test_tg877_a_new_vote_notifies_the_author_once() -> None:
    photo = _photo(OTHER)
    notifier = SpyPhotoVoteNotifier()
    posts = FakePostRepository([photo])
    async for client, auth in _client(posts, votes=FakePhotoVoteRepository(posts)):
        app = client._transport.app  # type: ignore[attr-defined]
        app.dependency_overrides[get_photo_vote_notifier] = lambda: notifier
        for _ in range(2):
            response = await client.put(
                f"/api/events/{EVENT.id}/photo-vote",
                json={"post_id": str(photo.id)},
                headers=auth,
            )
            assert response.status_code == 204

    assert notifier.calls == [(ME.id, OTHER.id, EVENT.id)]
