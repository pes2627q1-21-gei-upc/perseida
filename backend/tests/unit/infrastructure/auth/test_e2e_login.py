"""TG-361: the E2E login is only installed when explicitly enabled."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


async def test_tg361_test_login_disabled_is_absent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("E2E_LOGIN_ENABLED", raising=False)
    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (
            await client.post("/api/auth/test-login", json={"role": "admin"})
        ).status_code == 404
    assert "/api/auth/test-login" not in app.openapi()["paths"]


async def test_tg361_test_login_is_registered_only_when_enabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    app = create_app()
    from app.infrastructure.auth.dependencies import get_auth_service
    from app.infrastructure.e2e.dependencies import get_factory

    app.dependency_overrides[get_auth_service] = lambda: None
    app.dependency_overrides[get_factory] = lambda: None
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (
            await client.post("/api/auth/test-login", json={"role": "invalid"})
        ).status_code == 422
    assert "/api/auth/test-login" not in app.openapi()["paths"]


def test_tg361_rejects_enabling_test_login_in_production(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("E2E_LOGIN_ENABLED", "true")
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(ValueError):
        create_app()
