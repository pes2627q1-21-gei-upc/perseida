from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import Request

from app.application.auth.test_login_service import TestLoginService
from app.infrastructure.auth.dependencies import AuthServiceDep
from app.infrastructure.e2e.role_store import SqlTestRoleStore


def get_factory(request: Request) -> async_sessionmaker[AsyncSession]:
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    return factory


def get_test_login_service(
    auth: AuthServiceDep,
    factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_factory)],
) -> TestLoginService:
    return TestLoginService(auth, SqlTestRoleStore(factory))
