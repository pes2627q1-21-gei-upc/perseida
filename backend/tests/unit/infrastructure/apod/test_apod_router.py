from collections.abc import AsyncIterator
from datetime import date

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.application.apod.apod_service import ApodService
from app.domain.apod.models import MediaType
from app.infrastructure.apod.dependencies import get_apod_service
from app.infrastructure.apod.router import ApodResponse, router
from app.infrastructure.auth.dependencies import get_auth_service
from app.infrastructure.streaks.dependencies import get_streak_service
from app.infrastructure.users.dependencies import get_user_service
from tests.factories.apod import make_apod
from tests.fakes.apod import FakeApodProvider, FakeApodTranslator
from tests.fakes.cache import FakeCache

TODAY = date(2026, 10, 14)
PAST = date(2026, 10, 1)


def test_from_apod_maps_entity_fields_to_the_api_names() -> None:
    apod = make_apod(apod_date=PAST, media_type=MediaType.VIDEO, copyright="Jane Doe")

    response = ApodResponse.from_apod(apod)

    assert response.model_dump(mode="json") == {
        "date": "2026-10-01",
        "title": apod.title,
        "explanation": apod.explanation,
        "media_type": "video",
        "url": apod.media_url,
        "copyright": "Jane Doe",
    }


def test_from_apod_without_copyright_keeps_it_null() -> None:
    assert ApodResponse.from_apod(make_apod()).copyright is None


@pytest.fixture
def provider() -> FakeApodProvider:
    return FakeApodProvider([make_apod(TODAY), make_apod(PAST)], today=TODAY)


@pytest.fixture
def app(provider: FakeApodProvider) -> FastAPI:
    # Router only, not create_app(): the full-app flow is TG-116.
    app = FastAPI()
    app.include_router(router, prefix="/api")
    # No session in these tests: the optional-session dependencies are not used.
    app.dependency_overrides[get_auth_service] = lambda: object()
    app.dependency_overrides[get_user_service] = lambda: object()
    app.dependency_overrides[get_streak_service] = lambda: object()
    app.dependency_overrides[get_apod_service] = lambda: ApodService(
        provider, today=lambda: TODAY
    )
    return app


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as http:
        yield http


async def test_get_apod_without_date_returns_today(
    client: AsyncClient, provider: FakeApodProvider
) -> None:
    response = await client.get("/api/apod")

    assert response.status_code == 200
    assert response.json()["date"] == "2026-10-14"
    assert provider.requested == [None]


async def test_get_apod_with_date_returns_that_day(
    client: AsyncClient, provider: FakeApodProvider
) -> None:
    response = await client.get("/api/apod", params={"date": "2026-10-01"})

    assert response.status_code == 200
    assert response.json()["date"] == "2026-10-01"
    assert provider.requested == [PAST]


def test_openapi_documents_the_optional_date_parameter(app: FastAPI) -> None:
    operation = app.openapi()["paths"]["/api/apod"]["get"]

    (parameter,) = (p for p in operation["parameters"] if p["name"] == "date")
    assert parameter["in"] == "query"
    assert parameter["required"] is False


def test_tg869_openapi_documents_the_optional_language(app: FastAPI) -> None:
    operation = app.openapi()["paths"]["/api/apod"]["get"]

    (parameter,) = (p for p in operation["parameters"] if p["name"] == "lang")
    assert parameter["in"] == "query"
    assert parameter["required"] is False


async def test_tg869_the_apod_comes_in_the_language_asked(
    app: FastAPI, client: AsyncClient, provider: FakeApodProvider
) -> None:
    app.dependency_overrides[get_apod_service] = lambda: ApodService(
        provider,
        today=lambda: TODAY,
        translator=FakeApodTranslator(),
        cache=FakeCache(),
    )

    response = await client.get("/api/apod", params={"lang": "es"})

    assert response.status_code == 200
    assert response.json()["title"] == f"[es] {make_apod(TODAY).title}"


async def test_tg869_an_unknown_language_is_a_422(client: AsyncClient) -> None:
    response = await client.get("/api/apod", params={"lang": "fr"})

    assert response.status_code == 422
