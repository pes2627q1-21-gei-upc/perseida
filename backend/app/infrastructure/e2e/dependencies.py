from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import HTTPConnection

from app.application.auth.auth_service import AuthService
from app.application.auth.test_login_service import TestLoginService
from app.infrastructure.e2e.role_store import SqlTestRoleStore


def build_test_login_service(
    auth: AuthService, factory: async_sessionmaker[AsyncSession]
) -> TestLoginService:
    """Wire the test login service; called once from the lifespan in E2E mode."""
    return TestLoginService(auth, SqlTestRoleStore(factory))


def get_test_login_service(conn: HTTPConnection) -> TestLoginService:
    # Built in the lifespan, like the auth service it wraps (ADR-0017).
    service: TestLoginService = conn.app.state.test_login_service
    return service
