import uuid
from datetime import UTC, datetime

import pytest

from app.domain.shared.errors import ConflictError, ValidationError
from app.domain.users.models import AccountStatus, Role, User

AT = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
ADMIN_ID = uuid.uuid7()


def _user(**overrides: object) -> User:
    now = datetime.now(UTC)
    data: dict[str, object] = {
        "id": uuid.uuid7(),
        "google_sub": "sub-123",
        "email": "ada@example.test",
        "created_at": now,
        "last_login_at": now,
    }
    data.update(overrides)
    return User.model_validate(data)


def _suspended(**overrides: object) -> User:
    data: dict[str, object] = {
        "status": AccountStatus.SUSPENDED,
        "suspension_reason": "Spam",
        "suspended_at": AT,
        "suspended_by": ADMIN_ID,
    }
    data.update(overrides)
    return _user(**data)


# --- camps nous ---------------------------------------------------------


def test_suspension_fields_default_to_none() -> None:
    # TG-78 / TG-686: un compte nou no té dades de suspensió
    user = _user()

    assert user.suspension_reason is None
    assert user.suspended_at is None
    assert user.suspended_by is None


# --- suspend: camí feliç ------------------------------------------------


@pytest.mark.parametrize("role", [Role.USER, Role.MODERATOR])
def test_suspend_sets_status_and_audit_fields(role: Role) -> None:
    # TG-78 / TG-686: user i moderator es poden suspendre
    user = _user(role=role)

    result = user.suspend("Spam repetit", ADMIN_ID, AT)

    assert result.status is AccountStatus.SUSPENDED
    assert result.suspension_reason == "Spam repetit"
    assert result.suspended_at == AT
    assert result.suspended_by == ADMIN_ID
    assert result.role is role
    assert result.id == user.id


def test_suspend_does_not_mutate_the_original() -> None:
    user = _user()

    user.suspend("Spam", ADMIN_ID, AT)

    assert user.status is AccountStatus.ACTIVE
    assert user.suspension_reason is None
    assert user.suspended_at is None
    assert user.suspended_by is None


def test_suspend_returns_a_new_instance() -> None:
    user = _user()

    assert user.suspend("Spam", ADMIN_ID, AT) is not user


def test_suspend_trims_the_reason() -> None:
    result = _user().suspend("  Spam  \n", ADMIN_ID, AT)

    assert result.suspension_reason == "Spam"


def test_suspend_keeps_inner_whitespace() -> None:
    result = _user().suspend("  molt   spam  ", ADMIN_ID, AT)

    assert result.suspension_reason == "molt   spam"


def test_suspend_accepts_a_one_character_reason() -> None:
    assert _user().suspend("x", ADMIN_ID, AT).suspension_reason == "x"


def test_suspend_accepts_a_500_character_reason() -> None:
    reason = "a" * 500

    assert _user().suspend(reason, ADMIN_ID, AT).suspension_reason == reason


def test_suspend_accepts_500_characters_after_trimming() -> None:
    reason = "a" * 500

    result = _user().suspend(f"  {reason}  ", ADMIN_ID, AT)

    assert result.suspension_reason == reason


# --- suspend: motiu invàlid --------------------------------------------


@pytest.mark.parametrize("reason", ["", " ", "   ", "\n\t "])
def test_suspend_rejects_an_empty_or_blank_reason(reason: str) -> None:
    with pytest.raises(ValidationError) as info:
        _user().suspend(reason, ADMIN_ID, AT)

    assert info.value.code == "SUSPENSION_REASON_EMPTY"
    assert info.value.message == "The suspension reason must not be empty"


@pytest.mark.parametrize(
    "reason",
    ["\u200b\u200b", " \u200b \u2060 ", "\u200d", "\ufeff\u202e", "\u2800"],
)
def test_suspend_rejects_a_reason_of_only_invisible_characters(reason: str) -> None:
    # TG-78 criteri 4 i ADR-0024: un motiu invisible és un motiu buit
    with pytest.raises(ValidationError) as info:
        _user().suspend(reason, ADMIN_ID, AT)

    assert info.value.code == "SUSPENSION_REASON_EMPTY"


# --- suspend: neteja del motiu (text escrit per una persona, ADR-0024) ----


def test_suspend_keeps_the_line_breaks_and_tabs_of_the_reason() -> None:
    result = _user().suspend("Spam\nrepetit\tal xat", ADMIN_ID, AT)

    assert result.suspension_reason == "Spam\nrepetit\tal xat"


def test_suspend_drops_control_and_dangerous_invisible_characters() -> None:
    result = _user().suspend("Sp\x00am\u202e re\u200bpetit\x07", ADMIN_ID, AT)

    assert result.suspension_reason == "Spam repetit"


def test_the_length_limit_counts_the_reason_after_cleaning() -> None:
    reason = "a" * 500

    result = _user().suspend(f"{reason}\u200b\u202e", ADMIN_ID, AT)

    assert result.suspension_reason == reason


@pytest.mark.parametrize("reason", ["a" * 501, "  " + "a" * 501 + "  "])
def test_suspend_rejects_a_reason_over_500_characters(reason: str) -> None:
    with pytest.raises(ValidationError) as info:
        _user().suspend(reason, ADMIN_ID, AT)

    assert info.value.code == "SUSPENSION_REASON_TOO_LONG"
    assert info.value.message == ("The suspension reason is over 500 characters")


def test_a_501_character_reason_is_an_error_not_a_silent_truncation() -> None:
    with pytest.raises(ValidationError) as info:
        _user().suspend("a" * 501, ADMIN_ID, AT)

    assert info.value.code == "SUSPENSION_REASON_TOO_LONG"


def test_a_500_character_reason_with_blanks_around_is_stored_trimmed() -> None:
    reason = "b" * 500

    result = _user().suspend(f" \n{reason}\t ", ADMIN_ID, AT)

    assert result.suspension_reason == reason
    assert len(result.suspension_reason) == 500


def test_an_invalid_reason_does_not_change_the_user() -> None:
    user = _user()

    with pytest.raises(ValidationError):
        user.suspend("", ADMIN_ID, AT)

    assert user.status is AccountStatus.ACTIVE


# --- suspend: regles de negoci -----------------------------------------


def _conflict(
    user: User, by: uuid.UUID = ADMIN_ID, reason: str = "Spam"
) -> ConflictError:
    with pytest.raises(ConflictError) as info:
        user.suspend(reason, by, AT)
    return info.value


def _conflict_code(user: User, by: uuid.UUID = ADMIN_ID, reason: str = "Spam") -> str:
    return _conflict(user, by, reason).code


@pytest.mark.parametrize(
    ("user", "by", "message"),
    [
        (_suspended(), ADMIN_ID, "The account is already suspended"),
        (
            _user(status=AccountStatus.BANNED),
            ADMIN_ID,
            "A deleted or banned account cannot be suspended or reactivated",
        ),
        (
            _user(deleted_at=AT),
            ADMIN_ID,
            "A deleted or banned account cannot be suspended or reactivated",
        ),
        (_user(role=Role.ADMIN), ADMIN_ID, "An admin cannot be suspended"),
    ],
)
def test_conflict_messages_describe_the_rule(
    user: User, by: uuid.UUID, message: str
) -> None:
    assert _conflict(user, by).message == message


def test_suspending_oneself_message() -> None:
    user = _user()

    assert _conflict(user, user.id).message == "An account cannot suspend itself"


def test_reactivate_conflict_message() -> None:
    with pytest.raises(ConflictError) as info:
        _user(status=AccountStatus.BANNED).reactivate()

    assert info.value.message == (
        "A deleted or banned account cannot be suspended or reactivated"
    )


def test_suspend_rejects_an_already_suspended_account() -> None:
    assert _conflict_code(_suspended()) == "ACCOUNT_ALREADY_SUSPENDED"


def test_suspending_twice_does_not_change_the_reason() -> None:
    user = _suspended(suspension_reason="Primer motiu")

    with pytest.raises(ConflictError):
        user.suspend("Un altre motiu", uuid.uuid7(), datetime.now(UTC))

    assert user.suspension_reason == "Primer motiu"
    assert user.suspended_at == AT
    assert user.suspended_by == ADMIN_ID


def test_suspend_rejects_a_banned_account() -> None:
    user = _user(status=AccountStatus.BANNED)

    assert _conflict_code(user) == "ACCOUNT_NOT_SUSPENDABLE"


def test_suspend_rejects_a_deleted_account() -> None:
    user = _user(deleted_at=AT)

    assert _conflict_code(user) == "ACCOUNT_NOT_SUSPENDABLE"


def test_suspend_rejects_a_deleted_and_suspended_account_as_not_suspendable() -> None:
    # esborrat guanya sobre "ja suspès"
    user = _suspended(deleted_at=AT)

    assert _conflict_code(user) == "ACCOUNT_NOT_SUSPENDABLE"


def test_suspend_rejects_suspending_oneself() -> None:
    user = _user()

    assert _conflict_code(user, by=user.id) == "CANNOT_SUSPEND_SELF"


def test_suspend_rejects_an_admin() -> None:
    user = _user(role=Role.ADMIN)

    assert _conflict_code(user) == "CANNOT_SUSPEND_ADMIN"


def test_an_admin_suspending_themselves_is_reported_as_self() -> None:
    # self guanya sobre admin
    user = _user(role=Role.ADMIN)

    assert _conflict_code(user, by=user.id) == "CANNOT_SUSPEND_SELF"


def test_already_suspended_wins_over_self_and_admin() -> None:
    user = _suspended(role=Role.ADMIN)

    assert _conflict_code(user, by=user.id) == "ACCOUNT_ALREADY_SUSPENDED"


def test_not_suspendable_wins_over_self_admin_and_invalid_reason() -> None:
    user = _user(role=Role.ADMIN, status=AccountStatus.BANNED)

    assert _conflict_code(user, by=user.id, reason="") == "ACCOUNT_NOT_SUSPENDABLE"


def test_business_rules_are_checked_before_the_reason() -> None:
    user = _user(role=Role.ADMIN)

    assert _conflict_code(user, reason="") == "CANNOT_SUSPEND_ADMIN"


def test_conflict_errors_are_not_validation_errors() -> None:
    with pytest.raises(ConflictError) as info:
        _user(role=Role.ADMIN).suspend("Spam", ADMIN_ID, AT)

    assert not isinstance(info.value, ValidationError)


# --- reactivate ---------------------------------------------------------


def test_reactivate_restores_active_and_clears_the_fields() -> None:
    result = _suspended().reactivate()

    assert result.status is AccountStatus.ACTIVE
    assert result.suspension_reason is None
    assert result.suspended_at is None
    assert result.suspended_by is None


def test_reactivate_does_not_mutate_the_original() -> None:
    user = _suspended()

    user.reactivate()

    assert user.status is AccountStatus.SUSPENDED
    assert user.suspension_reason == "Spam"
    assert user.suspended_at == AT
    assert user.suspended_by == ADMIN_ID


def test_reactivate_keeps_the_rest_of_the_account() -> None:
    user = _suspended(role=Role.MODERATOR, display_name="Ada")

    result = user.reactivate()

    assert result.id == user.id
    assert result.role is Role.MODERATOR
    assert result.display_name == "Ada"
    assert result.email == user.email


def test_reactivate_is_idempotent_on_an_active_account() -> None:
    user = _user()

    result = user.reactivate()

    assert result == user
    assert result.status is AccountStatus.ACTIVE


def test_suspend_then_reactivate_round_trips() -> None:
    user = _user()

    assert user.suspend("Spam", ADMIN_ID, AT).reactivate() == user


def test_reactivate_rejects_a_banned_account() -> None:
    with pytest.raises(ConflictError) as info:
        _user(status=AccountStatus.BANNED).reactivate()

    assert info.value.code == "ACCOUNT_NOT_SUSPENDABLE"


@pytest.mark.parametrize("status", list(AccountStatus))
def test_reactivate_rejects_a_deleted_account_in_any_status(
    status: AccountStatus,
) -> None:
    user = _user(status=status, deleted_at=AT)

    with pytest.raises(ConflictError) as info:
        user.reactivate()

    assert info.value.code == "ACCOUNT_NOT_SUSPENDABLE"
