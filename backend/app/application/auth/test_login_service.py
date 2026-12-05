"""Application orchestration for the opt-in E2E identity."""

from typing import Protocol

from app.application.auth.auth_service import AuthService
from app.domain.auth.models import GoogleIdentity, SessionTokens


class TestRoleStore(Protocol):
    async def set_role(self, subject: str, email: str, role: str) -> None: ...


class TestLoginService:
    def __init__(self, auth: AuthService, roles: TestRoleStore) -> None:
        self._auth = auth
        self._roles = roles

    async def login(self, identity: GoogleIdentity, role: str) -> SessionTokens:
        async def prepare() -> None:
            await self._roles.set_role(identity.google_sub, identity.email, role)

        return await self._auth.login_test_identity(identity, prepare)
