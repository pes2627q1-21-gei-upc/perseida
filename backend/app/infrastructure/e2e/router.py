"""Opt-in test login, never included in the public OpenAPI contract."""

import hashlib
import re
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, field_validator

from app.application.auth.test_login_service import TestLoginService
from app.domain.auth.models import GoogleIdentity
from app.domain.users.models import Role
from app.infrastructure.auth.router import TokenResponse
from app.infrastructure.e2e.dependencies import get_test_login_service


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


router = APIRouter(prefix="/auth", include_in_schema=False)


@router.post("/test-login", response_model=TokenResponse)
async def test_login(
    body: TestLoginRequest,
    service: Annotated[TestLoginService, Depends(get_test_login_service)],
) -> TokenResponse:
    email = body.email or f"{body.role.value}@example.test"
    subject = "e2e:" + hashlib.sha256(email.encode()).hexdigest()
    tokens = await service.login(
        GoogleIdentity(google_sub=subject, email=email), body.role.value
    )
    return TokenResponse.from_tokens(tokens)
