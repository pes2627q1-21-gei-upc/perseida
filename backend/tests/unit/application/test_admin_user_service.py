import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.application.shared.cursor import decode_cursor, encode_cursor
from app.application.shared.error_codes import USER_NOT_FOUND
from app.application.shared.errors import ExternalServiceError
from app.application.users.admin_user_service import UserAdminPage, UserAdminService
from app.application.users.errors import INVALID_USER_CURSOR
from app.domain.shared.errors import ConflictError, NotFoundError, ValidationError
from app.domain.users.models import AccountStatus, Role, User
from app.domain.users.ports import UserCursor, UserListQuery, UserPage
from tests.fakes.auth import InMemorySessionStore
from tests.fakes.users import InMemoryUserRepository

NOW = datetime(2026, 11, 2, 9, 30, tzinfo=UTC)
REASON = "Missatges ofensius reiterats"
LOGGER_NAME = "app.application.users.admin_user_service"


class FakeUserAdminRepository:
    """Records the queries and the saved suspensions; can be made to fail."""

    def __init__(self, users: InMemoryUserRepository) -> None:
        self._users = users
        self.queries: list[UserListQuery] = []
        self.saved: list[User] = []
        self.page = UserPage(items=[])
        self.fail_on_save = False

    async def list_users(self, query: UserListQuery) -> UserPage:
        self.queries.append(query)
        return self.page

    async def save_suspension(self, user: User) -> None:
        if self.fail_on_save:
            raise RuntimeError("database down")
        self._users.users[user.google_sub] = user
        self.saved.append(user)


class SpySessionStore(InMemorySessionStore):
    def __init__(self) -> None:
        super().__init__()
        self.revoked: list[str] = []
        self.failing = False

    async def revoke_all(self, sub: str) -> None:
        if self.failing:
            raise ExternalServiceError("SESSION_UNAVAILABLE")
        self.revoked.append(sub)
        await super().revoke_all(sub)


def _user(**overrides: object) -> User:
    suffix = uuid.uuid4().hex[:8]
    user = User.create(google_sub=f"sub-{suffix}", email=f"user-{suffix}@example.test")
    return user.model_copy(update=overrides)


class Setup:
    def __init__(self, *users: User) -> None:
        self.admin = _user(role=Role.ADMIN)
        self.repo = InMemoryUserRepository(self.admin, *users)
        self.admin_repo = FakeUserAdminRepository(self.repo)
        self.sessions = SpySessionStore()
        self.service = UserAdminService(
            self.repo, self.admin_repo, self.sessions, now=lambda: NOW
        )


# --- suspend ---------------------------------------------------------------


async def test_suspend_saves_the_suspension_and_revokes_the_sessions() -> None:
    # TG-78: suspendre un usuari actiu amb motiu, i tancar-li les sessions
    target = _user()
    s = Setup(target)

    result = await s.service.suspend(s.admin, target.id, REASON)

    assert result.status is AccountStatus.SUSPENDED
    assert result.suspension_reason == REASON
    assert result.suspended_at == NOW
    assert result.suspended_by == s.admin.id
    assert s.admin_repo.saved == [result]
    assert s.sessions.revoked == [target.google_sub]


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"status": AccountStatus.BANNED}, "ACCOUNT_NOT_SUSPENDABLE"),
        ({"role": Role.ADMIN}, "CANNOT_SUSPEND_ADMIN"),
        (
            {
                "status": AccountStatus.SUSPENDED,
                "suspension_reason": "motiu original",
                "suspended_at": NOW - timedelta(days=1),
                "suspended_by": uuid.uuid4(),
            },
            "ACCOUNT_ALREADY_SUSPENDED",
        ),
    ],
)
async def test_suspend_propagates_the_domain_rules_and_does_nothing(
    overrides: dict[str, object], code: str
) -> None:
    # TG-78: regles de domini (banned, admin, ja suspès)
    target = _user(**overrides)
    s = Setup(target)

    with pytest.raises(ConflictError) as error:
        await s.service.suspend(s.admin, target.id, REASON)

    assert error.value.code == code
    assert s.admin_repo.saved == []
    assert s.sessions.revoked == []


async def test_suspend_keeps_the_original_reason_of_an_already_suspended_account() -> (
    None
):
    # TG-78: ja suspès, el motiu no canvia
    original_by = uuid.uuid4()
    target = _user(
        status=AccountStatus.SUSPENDED,
        suspension_reason="motiu original",
        suspended_at=NOW - timedelta(days=1),
        suspended_by=original_by,
    )
    s = Setup(target)

    with pytest.raises(ConflictError):
        await s.service.suspend(s.admin, target.id, "un altre motiu")

    stored = s.repo.users[target.google_sub]
    assert stored.suspension_reason == "motiu original"
    assert stored.suspended_by == original_by


async def test_suspend_rejects_suspending_oneself() -> None:
    # TG-78: autosuspensió
    s = Setup()
    # the acting admin is the target; a non-admin role is needed to reach the rule
    me = s.admin.model_copy(update={"role": Role.MODERATOR})
    s.repo.users[me.google_sub] = me

    with pytest.raises(ConflictError) as error:
        await s.service.suspend(me, me.id, REASON)

    assert error.value.code == "CANNOT_SUSPEND_SELF"
    assert s.admin_repo.saved == []
    assert s.sessions.revoked == []


@pytest.mark.parametrize("reason", ["", "   ", "x" * 501])
async def test_suspend_rejects_an_invalid_reason_and_does_nothing(reason: str) -> None:
    # TG-78: motiu buit o massa llarg
    target = _user()
    s = Setup(target)

    with pytest.raises(ValidationError):
        await s.service.suspend(s.admin, target.id, reason)

    assert s.admin_repo.saved == []
    assert s.sessions.revoked == []


async def test_suspend_unknown_user_is_not_found() -> None:
    # TG-78: usuari inexistent
    s = Setup()

    with pytest.raises(NotFoundError) as error:
        await s.service.suspend(s.admin, uuid.uuid4(), REASON)

    assert error.value.code == USER_NOT_FOUND
    assert s.admin_repo.saved == []
    assert s.sessions.revoked == []


async def test_suspend_deleted_user_is_not_found_before_any_domain_rule() -> None:
    # TG-78: un esborrat es tracta com a inexistent, també si és admin o banned
    target = _user(deleted_at=NOW, role=Role.ADMIN, status=AccountStatus.BANNED)
    s = Setup(target)

    with pytest.raises(NotFoundError) as error:
        await s.service.suspend(s.admin, target.id, REASON)

    assert error.value.code == USER_NOT_FOUND
    assert s.admin_repo.saved == []
    assert s.sessions.revoked == []


async def test_suspend_succeeds_and_warns_when_redis_is_down(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-78: Redis caigut -> compte suspès igualment, avís sense dades personals
    target = _user()
    s = Setup(target)
    s.sessions.failing = True

    with caplog.at_level(logging.DEBUG):
        result = await s.service.suspend(s.admin, target.id, REASON)

    assert result.status is AccountStatus.SUSPENDED
    assert s.admin_repo.saved == [result]
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert target.google_sub not in caplog.text
    assert target.email not in caplog.text
    assert REASON not in caplog.text


async def test_suspend_database_failure_propagates_and_does_not_revoke() -> None:
    # TG-78: si desar falla, no es revoquen les sessions
    target = _user()
    s = Setup(target)
    s.admin_repo.fail_on_save = True

    with pytest.raises(RuntimeError):
        await s.service.suspend(s.admin, target.id, REASON)

    assert s.sessions.revoked == []


# --- reactivate ------------------------------------------------------------


async def test_reactivate_clears_the_suspension_and_keeps_the_sessions() -> None:
    # TG-78: reactivar un suspès
    target = _user(
        status=AccountStatus.SUSPENDED,
        suspension_reason=REASON,
        suspended_at=NOW - timedelta(days=1),
        suspended_by=uuid.uuid4(),
    )
    s = Setup(target)

    result = await s.service.reactivate(target.id, s.admin)

    assert result.status is AccountStatus.ACTIVE
    assert result.suspension_reason is None
    assert result.suspended_at is None
    assert result.suspended_by is None
    assert s.admin_repo.saved == [result]
    assert s.sessions.revoked == []


async def test_reactivate_active_account_is_idempotent(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-78: ja actiu -> sense desar, sense traça, sense tocar sessions
    target = _user()
    s = Setup(target)

    with caplog.at_level(logging.DEBUG):
        result = await s.service.reactivate(target.id, s.admin)

    assert result == target
    assert s.admin_repo.saved == []
    assert s.sessions.revoked == []
    assert [r for r in caplog.records if r.name == LOGGER_NAME] == []


async def test_reactivate_banned_account_conflicts() -> None:
    # TG-78: banned -> 409
    target = _user(status=AccountStatus.BANNED)
    s = Setup(target)

    with pytest.raises(ConflictError) as error:
        await s.service.reactivate(target.id, s.admin)

    assert error.value.code == "ACCOUNT_NOT_SUSPENDABLE"
    assert s.admin_repo.saved == []


async def test_reactivate_unknown_user_is_not_found() -> None:
    # TG-78: inexistent
    s = Setup()

    with pytest.raises(NotFoundError) as error:
        await s.service.reactivate(uuid.uuid4(), s.admin)

    assert error.value.code == USER_NOT_FOUND


async def test_reactivate_deleted_user_is_not_found() -> None:
    # TG-78: esborrat
    target = _user(deleted_at=NOW, status=AccountStatus.SUSPENDED)
    s = Setup(target)

    with pytest.raises(NotFoundError) as error:
        await s.service.reactivate(target.id, s.admin)

    assert error.value.code == USER_NOT_FOUND
    assert s.admin_repo.saved == []


# --- audit trail (ADR-0022) -----------------------------------------------


async def test_suspension_and_reactivation_leave_a_trace_without_personal_data(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-78: traça amb ids i hora; mai correu, motiu ni google_sub
    target = _user()
    s = Setup(target)

    with caplog.at_level(logging.DEBUG):
        await s.service.suspend(s.admin, target.id, REASON)
        await s.service.reactivate(target.id, s.admin)

    records = [r for r in caplog.records if r.name == LOGGER_NAME]
    assert [r.levelno for r in records] == [logging.INFO, logging.INFO]
    assert [r.getMessage() for r in records] == ["user suspended", "user reactivated"]
    for record, action in zip(
        records, ("user suspended", "user reactivated"), strict=True
    ):
        assert record.__dict__["action"] == action
        assert record.__dict__["actor_id"] == str(s.admin.id)
        assert record.__dict__["target_id"] == str(target.id)
        assert record.__dict__["at"] == NOW.isoformat()
    everything = " ".join(str(r.__dict__) + r.getMessage() for r in caplog.records)
    for secret in (target.email, REASON, target.google_sub):
        assert secret not in everything
        assert secret not in caplog.text


async def test_failed_suspension_leaves_no_trace(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # TG-78: només les accions efectives es registren
    target = _user(status=AccountStatus.BANNED)
    s = Setup(target)

    with caplog.at_level(logging.DEBUG), pytest.raises(ConflictError):
        await s.service.suspend(s.admin, target.id, REASON)

    assert [r for r in caplog.records if r.name == LOGGER_NAME] == []


# --- list_users ------------------------------------------------------------


async def test_list_users_passes_the_filters_and_defaults() -> None:
    # TG-78: paràmetres tal qual, límit per defecte 25
    s = Setup()

    await s.service.list_users(
        q=" Ada ", status=AccountStatus.SUSPENDED, role=Role.USER, limit=10
    )
    await s.service.list_users()

    assert s.admin_repo.queries == [
        UserListQuery(
            q=" Ada ",
            status=AccountStatus.SUSPENDED,
            role=Role.USER,
            limit=10,
            cursor=None,
        ),
        UserListQuery(q=None, status=None, role=None, limit=25, cursor=None),
    ]


async def test_list_users_without_next_page_returns_no_cursor() -> None:
    # TG-78: última pàgina
    user = _user()
    s = Setup()
    s.admin_repo.page = UserPage(items=[user], next_cursor=None)

    page = await s.service.list_users()

    assert page == UserAdminPage(items=[user], next_cursor=None)


async def test_list_users_encodes_the_next_cursor() -> None:
    # TG-78: next_cursor opac
    last = _user()
    s = Setup()
    s.admin_repo.page = UserPage(
        items=[last], next_cursor=UserCursor(last.created_at, last.id)
    )

    page = await s.service.list_users()

    assert page.next_cursor == encode_cursor(last.created_at, last.id)


async def test_list_users_decodes_the_incoming_cursor() -> None:
    # TG-78: el cursor entrant arriba al repositori com a UserCursor
    at, id_ = NOW, uuid.uuid4()
    s = Setup()

    await s.service.list_users(cursor=encode_cursor(at, id_))

    assert decode_cursor(encode_cursor(at, id_), INVALID_USER_CURSOR) == (at, id_)
    assert s.admin_repo.queries[0].cursor == UserCursor(at, id_)


async def test_list_users_rejects_a_malformed_cursor() -> None:
    # TG-78: cursor invàlid
    s = Setup()

    with pytest.raises(ValidationError) as error:
        await s.service.list_users(cursor="not-a-cursor")

    assert error.value.code == INVALID_USER_CURSOR
    assert s.admin_repo.queries == []


# --- suspender names (TG-78 criteri 12) -------------------------------------


def test_a_user_page_has_no_suspender_names_by_default() -> None:
    assert UserPage(items=[]).suspended_by_names == {}


async def test_list_users_passes_the_suspender_names_as_they_come() -> None:
    # TG-78 criteri 12: el mapping del repositori arriba tal qual a la pàgina
    s = Setup()
    named, nameless = uuid.uuid4(), uuid.uuid4()
    names = {named: "Ada Admin", nameless: None}
    s.admin_repo.page = UserPage(items=[_user()], suspended_by_names=names)

    page = await s.service.list_users()

    assert page.suspended_by_names == names
