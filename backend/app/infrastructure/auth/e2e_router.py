"""Opt-in test login, never included in the public OpenAPI contract."""

import hashlib
import re
from typing import Annotated, Self

from fastapi import APIRouter, Depends
from pydantic import BaseModel, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlmodel import col
from starlette.requests import Request

from app.application.auth.test_login_service import TestLoginService
from app.application.users.errors import EMAIL_ALREADY_REGISTERED
from app.domain.auth.models import GoogleIdentity
from app.domain.shared.errors import ConflictError
from app.domain.users.models import Role
from app.infrastructure.auth.dependencies import AuthServiceDep
from app.infrastructure.auth.router import TokenResponse
from app.infrastructure.users.tables import UserIdentityRow, UserRow


class E2ESettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )
    e2e_login_enabled: bool = False
    app_env: str = "local"

    @model_validator(mode="after")
    def reject_production(self) -> Self:
        if self.e2e_login_enabled and self.app_env.strip().lower() == "production":
            raise ValueError("E2E login cannot be enabled in production")
        return self


class TestLoginRequest(BaseModel):
    role: Role
    email: str | None = None

    @field_validator("email")
    @classmethod
    def only_reserved_test_domain(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip().lower()
        if not re.fullmatch(r"[a-z0-9][a-z0-9._+-]{0,100}@example\.test", value):
            raise ValueError("Only example.test identities are allowed")
        return value


def get_factory(request: Request) -> async_sessionmaker[AsyncSession]:
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    return factory


class SqlTestRoleStore:
    def __init__(self, factory: async_sessionmaker[AsyncSession]) -> None:
        self._factory = factory

    async def set_role(self, subject: str, email: str, role: Role) -> None:
        async with self._factory() as session, session.begin():
            user_id = select(col(UserIdentityRow.user_id)).where(
                col(UserIdentityRow.provider) == "google",
                col(UserIdentityRow.subject) == subject,
            )
            result = await session.execute(
                update(UserRow)
                .where(col(UserRow.id).in_(user_id), col(UserRow.email) == email)
                .values(role=role.value)
                .returning(col(UserRow.id))
            )
            if result.scalar_one_or_none() is None:
                raise ConflictError(EMAIL_ALREADY_REGISTERED)


def get_test_login_service(
    auth: AuthServiceDep,
    factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_factory)],
) -> TestLoginService:
    return TestLoginService(auth, SqlTestRoleStore(factory))


router = APIRouter(prefix="/auth", include_in_schema=False)


@router.post("/test-login", response_model=TokenResponse)
async def test_login(
    body: TestLoginRequest,
    service: Annotated[TestLoginService, Depends(get_test_login_service)],
) -> TokenResponse:
    email = body.email or f"{body.role.value}@example.test"
    subject = "e2e:" + hashlib.sha256(email.encode()).hexdigest()
    tokens = await service.login(
        GoogleIdentity(google_sub=subject, email=email), body.role
    )
    return TokenResponse.from_tokens(tokens)
