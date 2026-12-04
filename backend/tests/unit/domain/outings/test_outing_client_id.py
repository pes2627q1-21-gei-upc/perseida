"""Outing: the optional idempotency key ``client_id`` (TG-66, tasca 787)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.domain.outings.models import Outing, OutingChanges
from app.domain.shared.location import Location

NOW = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
MONTSEC = Location(latitude=42.0517, longitude=0.7296)


def _create(**overrides: Any) -> Outing:
    fields: dict[str, Any] = {
        "author_id": uuid.uuid7(),
        "title": "Perseides al Montsec",
        "description": "",
        "starts_at": NOW + timedelta(days=1),
        "ends_at": NOW + timedelta(days=1, hours=3),
        "location": MONTSEC,
        "event_id": None,
        "now": NOW,
    }
    fields.update(overrides)
    return Outing.create(**fields)


def test_tg66_an_outing_has_no_client_id_by_default() -> None:
    assert _create().client_id is None


def test_tg66_an_outing_keeps_its_client_id_after_an_update() -> None:
    client_id = uuid.uuid4()

    outing = _create(client_id=client_id)
    updated = outing.update(
        OutingChanges(title="Nou títol"), now=NOW + timedelta(minutes=1)
    )

    assert outing.client_id == client_id
    assert updated.client_id == client_id
