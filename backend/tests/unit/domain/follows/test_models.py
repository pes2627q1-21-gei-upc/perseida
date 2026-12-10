"""TG-62 (task #742): the follow relation and who can be followed.

Criterion 2 (rules): nobody follows themselves, suspended and banned accounts
cannot be followed (USER_NOT_FOLLOWABLE), a deleted account does not exist
(USER_NOT_FOUND).
"""

import inspect
import uuid
from datetime import UTC, datetime

import pytest
from hypothesis import given
from hypothesis import strategies as st
from pydantic import ValidationError as PydanticValidationError

from app.domain.follows import models as follows_models
from app.domain.follows.errors import (
    CANNOT_FOLLOW_SELF,
    FOLLOW_BLOCKED,
    USER_NOT_FOLLOWABLE,
)
from app.domain.follows.models import (
    Follow,
    FollowCounts,
    FollowCursor,
    FollowListItem,
    FollowOutcome,
    FollowPage,
    ensure_followable,
)
from app.domain.shared.errors import BusinessRuleViolation, NotFoundError

FOLLOWER = uuid.uuid7()
FOLLOWED = uuid.uuid7()
NOW = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)


def test_tg62_c2_error_codes_are_stable() -> None:
    assert CANNOT_FOLLOW_SELF == "CANNOT_FOLLOW_SELF"
    assert USER_NOT_FOLLOWABLE == "USER_NOT_FOLLOWABLE"
    assert FOLLOW_BLOCKED == "FOLLOW_BLOCKED"


def test_tg62_c2_outcomes_are_created_existing_and_blocked() -> None:
    assert {outcome.name for outcome in FollowOutcome} == {
        "CREATED",
        "EXISTING",
        "BLOCKED",
    }


def test_tg62_c2_create_keeps_the_direction_and_sets_id_and_time() -> None:
    follow = Follow.create(FOLLOWER, FOLLOWED)

    assert (follow.follower_id, follow.followed_id) == (FOLLOWER, FOLLOWED)
    assert follow.id.version == 7
    assert follow.created_at.utcoffset() is not None


def test_tg62_c2_create_generates_a_new_id_each_time() -> None:
    first = Follow.create(FOLLOWER, FOLLOWED)
    second = Follow.create(FOLLOWER, FOLLOWED)

    assert first.id != second.id


def test_tg62_c2_create_is_directional() -> None:
    forward = Follow.create(FOLLOWER, FOLLOWED)
    backward = Follow.create(FOLLOWED, FOLLOWER)

    assert (backward.follower_id, backward.followed_id) == (FOLLOWED, FOLLOWER)
    assert forward.id != backward.id


def test_tg62_c2_create_rejects_following_oneself() -> None:
    with pytest.raises(BusinessRuleViolation) as error:
        Follow.create(FOLLOWER, FOLLOWER)

    assert error.value.code == CANNOT_FOLLOW_SELF


def test_tg62_c2_the_model_itself_rejects_following_oneself() -> None:
    # Not only create(): building the model directly must not bypass the rule.
    with pytest.raises(BusinessRuleViolation) as error:
        Follow(
            id=uuid.uuid7(),
            follower_id=FOLLOWER,
            followed_id=FOLLOWER,
            created_at=NOW,
        )

    assert error.value.code == CANNOT_FOLLOW_SELF


def test_tg62_c2_created_at_must_have_a_time_zone() -> None:
    with pytest.raises(PydanticValidationError):
        Follow(
            id=uuid.uuid7(),
            follower_id=FOLLOWER,
            followed_id=FOLLOWED,
            created_at=datetime(2026, 12, 9, 12, 0),
        )


def test_tg62_c2_a_follow_is_immutable() -> None:
    follow = Follow.create(FOLLOWER, FOLLOWED)

    with pytest.raises(PydanticValidationError):
        follow.__setattr__("followed_id", FOLLOWER)


@given(st.uuids(), st.uuids())
def test_property_create_follows_only_between_two_different_users(
    follower: uuid.UUID, followed: uuid.UUID
) -> None:
    # TG-62 criterion 2: a follow never joins a user with themselves.
    if follower == followed:
        with pytest.raises(BusinessRuleViolation):
            Follow.create(follower, followed)
    else:
        follow = Follow.create(follower, followed)
        assert (follow.follower_id, follow.followed_id) == (follower, followed)


def test_tg62_c2_an_active_account_can_be_followed() -> None:
    ensure_followable(is_deleted=False, is_active=True)


def test_tg62_c2_a_suspended_or_banned_account_cannot_be_followed() -> None:
    # is_active is False for both: the follows domain does not know the statuses.
    with pytest.raises(BusinessRuleViolation) as error:
        ensure_followable(is_deleted=False, is_active=False)

    assert error.value.code == USER_NOT_FOLLOWABLE


def test_tg62_c2_a_deleted_account_does_not_exist() -> None:
    with pytest.raises(NotFoundError) as error:
        ensure_followable(is_deleted=True, is_active=True)

    assert error.value.code == "USER_NOT_FOUND"


def test_tg62_c2_deleted_wins_over_not_active() -> None:
    # Same precedence as User.account_status: a deleted account is a 404.
    with pytest.raises(NotFoundError) as error:
        ensure_followable(is_deleted=True, is_active=False)

    assert error.value.code == "USER_NOT_FOUND"


def test_tg62_c2_a_deleted_account_error_message_is_stable() -> None:
    with pytest.raises(NotFoundError) as error:
        ensure_followable(is_deleted=True, is_active=True)

    assert error.value.message == "The user does not exist"


def test_tg62_c2_a_not_followable_account_error_message_is_stable() -> None:
    with pytest.raises(BusinessRuleViolation) as error:
        ensure_followable(is_deleted=False, is_active=False)

    assert error.value.message == "The user cannot be followed"


def test_tg62_c2_the_follows_domain_does_not_import_the_users_domain() -> None:
    # Features do not import each other (backend-hexagonal.md); the service maps.
    source = inspect.getsource(follows_models)

    assert "app.domain.users" not in source


def test_tg62_c3_the_read_models_hold_what_the_api_needs() -> None:
    cursor = FollowCursor(at=NOW, id=FOLLOWER)
    item = FollowListItem(
        user_id=FOLLOWED,
        display_name="Ada",
        avatar_url=None,
        followed_at=NOW,
        is_following=True,
    )
    page = FollowPage(items=[item], next_cursor=cursor)

    assert FollowCounts(followers=3, following=5).followers == 3
    assert FollowCounts(followers=3, following=5).following == 5
    assert page.items == [item]
    assert page.next_cursor == cursor
    assert FollowPage(items=[]).next_cursor is None


def test_tg62_c3_a_cursor_with_a_naive_datetime_is_rejected() -> None:
    # A naive position would be compared with timestamptz in the keyset query.
    with pytest.raises(ValueError, match="aware"):
        FollowCursor(at=datetime(2026, 12, 9, 12, 0), id=FOLLOWER)  # noqa: DTZ001
