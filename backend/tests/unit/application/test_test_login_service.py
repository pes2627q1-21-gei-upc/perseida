"""TestLoginService and AuthService.login_test_identity with fake ports. TG-361."""

from datetime import UTC, datetime

import pytest

from app.application.auth.auth_service import AuthService, SessionDurations
from app.application.auth.errors import ACCOUNT_DELETED, ACCOUNT_SUSPENDED
from app.application.auth.test_login_service import TestLoginService
from app.application.shared.errors import ForbiddenError
from app.application.users.errors import EMAIL_ALREADY_REGISTERED
from app.domain.auth.models import AccountStatus, GoogleIdentity
from app.domain.shared.errors import ConflictError
from tests.fakes.auth import (
    FakeAccountGateway,
    FakeGoogleTokenVerifier,
    FakeTokenCodec,
    InMemorySessionStore,
)

NOW = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)
DURATIONS = SessionDurations(access_seconds=900, refresh_seconds=2_592_000)
IDENTITY = GoogleIdentity(google_sub="e2e-admin", email="admin@example.test")


class RecordingGateway(FakeAccountGateway):
    """Writes into a shared log, so the order against the role store is visible."""

    def __init__(self, log: list[str], status: AccountStatus) -> None:
        super().__init__(status)
        self._log = log

    async def get_status(self, identity, language=None):  # type: ignore[no-untyped-def]
        self._log.append("get_status")
        return await super().get_status(identity, language)


class FakeTestRoleStore:
    """Records the roles it was asked to give; ``failure`` simulates a conflict."""

    def __init__(self, log: list[str], failure: Exception | None = None) -> None:
        self._log = log
        self._failure = failure
        self.calls: list[tuple[str, str, str]] = []

    async def set_role(self, subject: str, email: str, role: str) -> None:
        self._log.append("set_role")
        if self._failure is not None:
            raise self._failure
        self.calls.append((subject, email, role))


def make_service(
    status: AccountStatus = AccountStatus.ACTIVE,
    role_failure: Exception | None = None,
) -> tuple[TestLoginService, FakeTestRoleStore, InMemorySessionStore, list[str]]:
    log: list[str] = []
    store = InMemorySessionStore()
    auth = AuthService(
        FakeGoogleTokenVerifier(IDENTITY),
        FakeTokenCodec(),
        store,
        RecordingGateway(log, status),
        DURATIONS,
        now=lambda: NOW,
    )
    roles = FakeTestRoleStore(log, role_failure)
    return TestLoginService(auth, roles), roles, store, log


async def test_login_checks_account_gives_role_then_issues_session() -> None:
    service, roles, store, log = make_service()

    tokens = await service.login(IDENTITY, "admin")

    assert log == ["get_status", "set_role"]
    assert roles.calls == [("e2e-admin", "admin@example.test", "admin")]
    assert len(store.entries) == 2
    assert tokens.access_token != tokens.refresh_token


async def test_login_issues_no_session_when_the_role_cannot_be_given() -> None:
    failure = ConflictError(EMAIL_ALREADY_REGISTERED)
    service, roles, store, log = make_service(role_failure=failure)

    with pytest.raises(ConflictError) as exc_info:
        await service.login(IDENTITY, "admin")

    assert exc_info.value.code == EMAIL_ALREADY_REGISTERED
    assert log == ["get_status", "set_role"]
    assert roles.calls == []
    assert store.entries == {}


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (AccountStatus.SUSPENDED, ACCOUNT_SUSPENDED),
        (AccountStatus.BANNED, ACCOUNT_SUSPENDED),
        (AccountStatus.DELETED, ACCOUNT_DELETED),
    ],
)
async def test_login_refuses_a_suspended_or_deleted_account_before_touching_the_role(
    status: AccountStatus, code: str
) -> None:
    service, roles, store, log = make_service(status)

    with pytest.raises(ForbiddenError) as exc_info:
        await service.login(IDENTITY, "admin")

    assert exc_info.value.code == code
    assert log == ["get_status"]
    assert roles.calls == []
    assert store.entries == {}
