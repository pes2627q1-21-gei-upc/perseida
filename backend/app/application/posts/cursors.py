import base64
import json
import uuid
from datetime import datetime

from app.domain.shared.errors import ValidationError


def encode_time_id_cursor(created_at: datetime, item_id: uuid.UUID) -> str:
    """Encode a ``(created_at, id)`` cursor as a canonical URL-safe base64 token."""
    raw = json.dumps(
        [created_at.isoformat(), str(item_id)],
        separators=(",", ":"),
    ).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_time_id_cursor(value: str) -> tuple[datetime, uuid.UUID]:
    """Decode and canonically validate an opaque ``(created_at, id)`` cursor."""
    try:
        if len(value) > 256:
            raise ValueError
        raw = base64.b64decode(
            value + "=" * (-len(value) % 4),
            altchars=b"-_",
            validate=True,
        )
        data = json.loads(raw)
        if (
            not isinstance(data, list)
            or len(data) != 2
            or not all(isinstance(x, str) for x in data)
        ):
            raise ValueError
        date = datetime.fromisoformat(data[0])
        if date.utcoffset() is None:
            raise ValueError
        item_id = uuid.UUID(data[1])
        if encode_time_id_cursor(date, item_id) != value:
            raise ValueError
        return date, item_id
    except (ValueError, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ValidationError("INVALID_CURSOR", "Cursor is invalid") from exc
