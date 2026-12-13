"""Unit tests for the human review admin router and schemas (TG-812, #845)."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.application.moderation.review_service import ModerationReviewService
from app.domain.auth.models import SessionClaims, TokenType
from app.domain.moderation.models import ContentKind, ReviewItem, ReviewPage
from app.domain.users.models import Role, User
from app.infrastructure.api.error_handlers import register_error_handlers
from app.infrastructure.auth.dependencies import get_current_session
from app.infrastructure.moderation.router import admin_router
from app.infrastructure.moderation.schemas import ModerationReviewResponse
from app.infrastructure.users.dependencies import get_user_service
from tests.fakes.moderation import (
    FakeApprovedContentListener,
    FakeModerationReviews,
    FakeModerationStatusNotifier,
)

NOW = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
AUTHOR_ID = uuid.UUID("0190a3f1-c9d2-7845-8000-0000000000bb")
MODERATOR = User.create(
    google_sub="sub-mod", email="mod@example.test", display_name="Mod"
).model_copy(update={"role": Role.MODERATOR})


class _FakeUserService:
    async def get_profile(self, user_id: str) -> User:
        return MODERATOR


def _review_item(
    *,
    kind: ContentKind = ContentKind.POST,
    is_edit: bool = False,
    image_path: str | None = None,
) -> ReviewItem:
    return ReviewItem(
        id=12,
        kind=kind,
        content_id=uuid.uuid7(),
        version=2 if is_edit else 1,
        text="text sintetic en revisio",
        category="harassment",
        author_id=AUTHOR_ID,
        author_name="Ada",
        flagged_at=NOW,
        is_edit=is_edit,
        image_path=image_path,
    )


def _client(items: list[ReviewItem]) -> AsyncClient:
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(admin_router, prefix="/api")
    log: list[str] = []
    app.state.moderation_review_service = ModerationReviewService(
        FakeModerationReviews(ReviewPage(items=items, next_cursor=None), log),
        FakeApprovedContentListener(log),
        FakeModerationStatusNotifier(log),
    )

    async def _session() -> SessionClaims:
        return SessionClaims(
            sub=str(MODERATOR.id),
            jti="jti-1",
            sid="sid-1",
            type=TokenType.ACCESS,
            exp=NOW + timedelta(hours=1),
        )

    def _users() -> _FakeUserService:
        return _FakeUserService()

    app.dependency_overrides[get_current_session] = _session
    app.dependency_overrides[get_user_service] = _users
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.parametrize(
    ("kind", "is_edit", "image_path", "expected_url"),
    [
        (ContentKind.POST, False, "posts/abc.jpg", "/media/posts/abc.jpg"),
        (ContentKind.POST, True, None, None),
        (ContentKind.POST, False, None, None),
        (ContentKind.CHAT_MESSAGE, False, None, None),
    ],
    ids=["new_post_with_image", "edit", "post_without_image", "chat_message"],
)
def test_tg812_c2_moderation_review_response_maps_image_url(
    kind: ContentKind,
    is_edit: bool,
    image_path: str | None,
    expected_url: str | None,
) -> None:
    item = _review_item(kind=kind, is_edit=is_edit, image_path=image_path)

    response = ModerationReviewResponse.build(item)

    assert response.image_url == expected_url


async def test_tg812_c2_get_moderation_reviews_rejects_story_content_type() -> None:
    async with _client([]) as client:
        response = await client.get(
            "/api/admin/moderation-reviews", params={"content_type": "story"}
        )

    assert response.status_code == 422
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "VALIDATION_ERROR"


async def test_tg812_c2_get_moderation_reviews_returns_image_url_in_items() -> None:
    items = [
        _review_item(kind=ContentKind.POST, is_edit=False, image_path="posts/abc.jpg"),
        _review_item(kind=ContentKind.POST, is_edit=True, image_path=None),
        _review_item(kind=ContentKind.CHAT_MESSAGE, is_edit=False, image_path=None),
    ]
    async with _client(items) as client:
        response = await client.get("/api/admin/moderation-reviews")

    assert response.status_code == 200
    body = response.json()
    assert [item["image_url"] for item in body["items"]] == [
        "/media/posts/abc.jpg",
        None,
        None,
    ]
