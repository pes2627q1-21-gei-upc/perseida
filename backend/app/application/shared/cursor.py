"""Opaque keyset cursors: a timestamp plus an id, as base64url JSON.

Shared by the paginated features. The id is a uuid (``encode_cursor``) or an
integer (``encode_int_cursor``, TG-812). Each feature builds its own cursor value
object from the pair and chooses the error code for an invalid cursor.
"""

import base64
import binascii
import json
import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from app.domain.shared.errors import ValidationError

CURSOR_MAX_LENGTH = 256
# An integer id is a bigint column: no other number can be compared with it.
_MIN_INT_ID, _MAX_INT_ID = -(2**63), 2**63 - 1


def _encode(at: datetime, id_: str | int) -> str:
    raw = json.dumps([at.isoformat(), id_], separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _decode[T](
    value: str,
    code: str,
    parse_id: Callable[[object], T],
    encode: Callable[[datetime, T], str],
) -> tuple[datetime, T]:
    """Decode ``value`` with ``parse_id`` and accept it only if ``encode`` gives it
    back as it is (the canonical form)."""
    try:
        if len(value) > CURSOR_MAX_LENGTH:
            raise ValueError
        raw = base64.b64decode(
            value + "=" * (-len(value) % 4), altchars=b"-_", validate=True
        )
        data = json.loads(raw)
        if not isinstance(data, list) or len(data) != 2 or not isinstance(data[0], str):
            raise ValueError
        date = datetime.fromisoformat(data[0])
        if date.utcoffset() is None:
            raise ValueError
        # OverflowError for a date with no instant in UTC: the database has none.
        date.astimezone(UTC)
        id_ = parse_id(data[1])
        if encode(date, id_) != value:
            raise ValueError
        return date, id_
    except (
        ValueError,
        TypeError,
        UnicodeError,
        binascii.Error,
        OverflowError,
        RecursionError,
    ) as exc:
        raise ValidationError(code) from exc


def _uuid_id(raw: object) -> uuid.UUID:
    if not isinstance(raw, str):
        raise ValueError
    return uuid.UUID(raw)


def _int_id(raw: object) -> int:
    # bool is an int in Python: refused, as any other type.
    if type(raw) is not int or not _MIN_INT_ID <= raw <= _MAX_INT_ID:
        raise ValueError
    return raw


def encode_cursor(at: datetime, id_: uuid.UUID) -> str:
    """Return the opaque string of the position ``(at, id_)``."""
    return _encode(at, str(id_))


def decode_cursor(value: str, code: str) -> tuple[datetime, uuid.UUID]:
    """Return the ``(timestamp, id)`` of an opaque cursor.

    Only the canonical form ``encode_cursor`` produces is accepted.

    Raises:
        ValidationError: with ``code`` if the cursor is malformed.
    """
    return _decode(value, code, _uuid_id, encode_cursor)


def encode_int_cursor(at: datetime, id_: int) -> str:
    """Return the opaque string of the position ``(at, id_)`` of an integer id."""
    return _encode(at, id_)


def decode_int_cursor(value: str, code: str) -> tuple[datetime, int]:
    """Return the ``(timestamp, id)`` of an opaque cursor of an integer id.

    Only the canonical form ``encode_int_cursor`` produces is accepted.

    Raises:
        ValidationError: with ``code`` if the cursor is malformed.
    """
    return _decode(value, code, _int_id, encode_int_cursor)
