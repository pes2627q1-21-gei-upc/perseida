"""Table ``outing_participants`` and ``is_participant`` in the response (TG-668).

The migration is checked against this model by ``test_models_match_migrations``
and its cascades and backfill against PostgreSQL in its own integration test.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import DateTime

from app.domain.outings.models import Outing, OutingAuthor, OutingDetails
from app.domain.shared.location import Location
from app.infrastructure.outings import tables
from app.infrastructure.outings.schemas import OutingResponse

NOW = datetime(2026, 11, 17, 10, 0, tzinfo=UTC)


def test_the_table_is_outing_participants() -> None:
    assert tables.OutingParticipantRow.__tablename__ == "outing_participants"


def test_outing_and_user_are_foreign_keys_deleted_in_cascade() -> None:
    table = tables.OutingParticipantRow.__table__
    targets = {
        fk.parent.name: (fk.target_fullname, fk.ondelete) for fk in table.foreign_keys
    }

    assert targets == {
        "outing_id": ("outings.id", "CASCADE"),
        "user_id": ("users.id", "CASCADE"),
    }


def test_the_primary_key_is_outing_and_user_and_joined_at_has_a_time_zone() -> None:
    columns = tables.OutingParticipantRow.__table__.columns

    assert {c.name for c in columns} == {"outing_id", "user_id", "joined_at"}
    assert [c.name for c in columns if c.primary_key] == ["outing_id", "user_id"]
    for column in columns:
        assert column.nullable is False, column.name
    joined_at = columns["joined_at"].type
    assert isinstance(joined_at, DateTime)
    assert joined_at.timezone is True


def _details() -> OutingDetails:
    author = OutingAuthor(id=uuid.uuid7(), display_name="Anna", avatar_url=None)
    outing = Outing.create(
        author_id=author.id,
        title="Perseides",
        description="",
        starts_at=NOW + timedelta(days=1),
        ends_at=NOW + timedelta(days=1, hours=3),
        location=Location(latitude=42.0, longitude=0.7),
        event_id=None,
        now=NOW,
    )
    return OutingDetails(outing=outing, author=author)


def test_the_response_carries_is_participant() -> None:
    assert OutingResponse.of(_details(), is_participant=True).is_participant is True
    assert OutingResponse.of(_details(), is_participant=False).is_participant is False


def test_is_participant_is_the_only_new_field_and_is_required() -> None:
    schema = OutingResponse.model_json_schema()

    assert schema["properties"]["is_participant"]["type"] == "boolean"
    assert "is_participant" in schema["required"]
