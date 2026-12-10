"""Opaque keyset cursors shared by the paginated features.

The cursor of a uuid id (TG-80 and the other lists) must not change. TG-812 (task
#845, criterion 2) adds the cursor of an integer id, for the queue of reviews
ordered by ``(flagged_at, id)``: same format, only the canonical form is accepted
and an invalid one is a ``ValidationError`` with the code the caller passes.
"""

import base64
import json
import uuid
from datetime import UTC, datetime, timedelta, timezone

import pytest

# The module is imported, not the names: while the integer cursor is missing, each
# test fails on its own instead of breaking the collection.
from app.application.shared import cursor
from app.domain.shared.errors import ValidationError

CODE = "SOME_INVALID_CURSOR"
AT = datetime(2026, 12, 8, 10, 30, 15, 123456, tzinfo=UTC)
REVIEW_ID = 4_294_967_311  # past 32 bits: the review id is a bigint
# The ends of a bigint: no other number can be the id of a review.
BIGINT_MIN, BIGINT_MAX = -(2**63), 2**63 - 1


def _raw(data: object, *, separators: tuple[str, str] = (",", ":")) -> str:
    raw = json.dumps(data, separators=separators).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


# --- uuid cursor: unchanged ---------------------------------------------------


def test_tg812_c2_the_uuid_cursor_still_round_trips() -> None:
    id_ = uuid.UUID("0190a3f1-c9d2-7845-8000-000000000001")

    assert cursor.decode_cursor(cursor.encode_cursor(AT, id_), CODE) == (AT, id_)


def test_tg812_c2_the_uuid_cursor_keeps_its_format() -> None:
    id_ = uuid.UUID("0190a3f1-c9d2-7845-8000-000000000001")

    assert cursor.encode_cursor(AT, id_) == _raw([AT.isoformat(), str(id_)])


# --- integer cursor -----------------------------------------------------------


@pytest.mark.parametrize("id_", [BIGINT_MIN, 1, 41, REVIEW_ID, BIGINT_MAX])
@pytest.mark.parametrize(
    "at",
    [AT, datetime(2026, 1, 1, tzinfo=timezone(timedelta(hours=2)))],
    ids=["utc", "plus-two"],
)
def test_tg812_c2_the_int_cursor_round_trips_exactly(at: datetime, id_: int) -> None:
    decoded = cursor.decode_int_cursor(cursor.encode_int_cursor(at, id_), CODE)

    assert decoded == (at, id_)
    assert decoded[0].utcoffset() == at.utcoffset()
    assert type(decoded[1]) is int


def test_tg812_c2_the_int_cursor_is_opaque_url_safe_text() -> None:
    value = cursor.encode_int_cursor(AT, REVIEW_ID)

    assert value
    assert set(value) <= set(
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    )


def test_tg812_c2_two_positions_have_two_int_cursors() -> None:
    assert cursor.encode_int_cursor(AT, 1) != cursor.encode_int_cursor(AT, 2)
    assert cursor.encode_int_cursor(AT, 1) != cursor.encode_int_cursor(
        AT + timedelta(microseconds=1), 1
    )


def _invalid_int_cursors() -> dict[str, str]:
    canonical = cursor.encode_int_cursor(AT, 41)
    return {
        "garbage": "cursor-corrupte-invalid",
        "empty": "",
        "not-base64": "!!!!",
        "padded": canonical + "=" * (-len(canonical) % 4 or 4),
        "spaced-json": _raw([AT.isoformat(), 41], separators=(", ", ": ")),
        "uuid-cursor": cursor.encode_cursor(AT, uuid.uuid7()),
        "uuid-id": _raw([AT.isoformat(), str(uuid.uuid7())]),
        "bool-id": _raw([AT.isoformat(), True]),
        "float-id": _raw([AT.isoformat(), 41.0]),
        "leading-zero-id": _raw([AT.isoformat(), "041"]),
        "null-id": _raw([AT.isoformat(), None]),
        "naive-date": _raw([AT.replace(tzinfo=None).isoformat(), 41]),
        "not-a-date": _raw(["ahir", 41]),
        "three-items": _raw([AT.isoformat(), 41, 1]),
        "object": _raw({"at": AT.isoformat(), "id": 41}),
        "too-long": cursor.encode_int_cursor(AT, 10**200),
        # They would reach the database as a value it cannot compare.
        "above-bigint": cursor.encode_int_cursor(AT, BIGINT_MAX + 1),
        "below-bigint": cursor.encode_int_cursor(AT, BIGINT_MIN - 1),
        # Valid ISO 8601 that has no instant in UTC (before year 1, past 9999).
        "date-before-utc": cursor.encode_int_cursor(
            datetime(1, 1, 1, tzinfo=timezone(timedelta(hours=14))), 41
        ),
        "date-after-utc": cursor.encode_int_cursor(
            datetime(9999, 12, 31, 23, tzinfo=timezone(timedelta(hours=-14))), 41
        ),
    }


INVALID_CASES = [
    "garbage",
    "empty",
    "not-base64",
    "padded",
    "spaced-json",
    "uuid-cursor",
    "uuid-id",
    "bool-id",
    "float-id",
    "leading-zero-id",
    "null-id",
    "naive-date",
    "not-a-date",
    "three-items",
    "object",
    "too-long",
    "above-bigint",
    "below-bigint",
    "date-before-utc",
    "date-after-utc",
]


def test_tg812_c2_the_invalid_int_cursor_cases_are_all_listed() -> None:
    # The names are listed by hand so that collecting them does not need the
    # integer cursor (while it is missing each case fails on its own).
    assert sorted(_invalid_int_cursors()) == sorted(INVALID_CASES)


@pytest.mark.parametrize("case", INVALID_CASES)
def test_tg812_c2_an_invalid_int_cursor_is_a_validation_error_with_the_code(
    case: str,
) -> None:
    value = _invalid_int_cursors()[case]

    with pytest.raises(ValidationError) as caught:
        cursor.decode_int_cursor(value, CODE)

    assert caught.value.code == CODE


def test_tg812_c2_a_too_long_int_cursor_is_past_the_maximum_length() -> None:
    # The "too-long" case above is rejected by its length, not by its content.
    assert len(cursor.encode_int_cursor(AT, 10**200)) > cursor.CURSOR_MAX_LENGTH


def test_tg812_c2_an_int_cursor_is_not_a_uuid_cursor() -> None:
    with pytest.raises(ValidationError) as caught:
        cursor.decode_cursor(cursor.encode_int_cursor(AT, 41), CODE)

    assert caught.value.code == CODE
