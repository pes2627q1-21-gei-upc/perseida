"""Table ``event_stories`` of the 24-hour stories (TG-68, TG-837).

The migration is checked against this model by ``test_models_match_migrations``
and its keys, CHECK and indexes against PostgreSQL in
``tests/integration/test_event_stories_migration.py``.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import CheckConstraint, DateTime, DefaultClause, String
from sqlmodel import SQLModel

from app.infrastructure.persistence import models
from app.infrastructure.stories.tables import StoryRow

NOW = datetime(2026, 12, 7, 21, 0, tzinfo=UTC)
# The Table that SQLModel builds for StoryRow (``StoryRow.__table__`` is untyped).
TABLE = SQLModel.metadata.tables["event_stories"]


def test_tg68_the_table_is_event_stories_and_is_registered_for_alembic() -> None:
    assert StoryRow.__tablename__ == "event_stories"
    # Imported in persistence/models.py like the other tables, so Alembic sees it.
    assert getattr(models, "StoryRow", None) is StoryRow
    assert TABLE.name == StoryRow.__tablename__


def test_tg68_event_and_user_are_foreign_keys_deleted_in_cascade() -> None:
    table = TABLE
    targets = {
        fk.parent.name: (fk.target_fullname, fk.ondelete) for fk in table.foreign_keys
    }

    assert targets == {
        "event_id": ("astronomical_events.id", "CASCADE"),
        "user_id": ("users.id", "CASCADE"),
    }


def test_tg68_every_column_is_required_and_the_times_have_a_time_zone() -> None:
    columns = TABLE.columns

    assert {c.name for c in columns} == {
        "id",
        "event_id",
        "user_id",
        "image_path",
        "created_at",
        "expires_at",
        "status",
    }
    assert [c.name for c in columns if c.primary_key] == ["id"]
    for column in columns:
        assert column.nullable is False, column.name
    for name in ("created_at", "expires_at"):
        kind = columns[name].type
        assert isinstance(kind, DateTime)
        assert kind.timezone is True, name
    image_path = columns["image_path"].type
    assert isinstance(image_path, String)
    assert image_path.length == 255


def test_tg68_the_id_and_created_at_are_filled_by_the_database() -> None:
    # ADR-0023: uuidv7() and now() on the server.
    columns = TABLE.columns

    for name, expression in (("id", "uuidv7()"), ("created_at", "now()")):
        default = columns[name].server_default
        assert isinstance(default, DefaultClause), name
        assert str(default.arg) == expression


def test_tg68_the_status_check_lists_the_three_states() -> None:
    checks = [
        str(c.sqltext) for c in TABLE.constraints if isinstance(c, CheckConstraint)
    ]

    assert len(checks) == 1
    for status in ("'pending'", "'approved'", "'in_review'"):
        assert status in checks[0]


def test_tg68_event_with_expiry_expiry_alone_and_user_id_are_indexed() -> None:
    indexed = sorted(
        [column.name for column in index.columns] for index in TABLE.indexes
    )

    assert indexed == [["event_id", "expires_at"], ["expires_at"], ["user_id"]]


def test_tg68_a_row_keeps_the_values_it_is_given() -> None:
    story_id, event_id, user_id = uuid.uuid7(), uuid.uuid7(), uuid.uuid7()

    row = StoryRow(
        id=story_id,
        event_id=event_id,
        user_id=user_id,
        image_path="stories/a.jpg",
        created_at=NOW,
        expires_at=NOW + timedelta(hours=24),
        status="pending",
    )

    assert (row.id, row.event_id, row.user_id) == (story_id, event_id, user_id)
    assert row.image_path == "stories/a.jpg"
    assert row.created_at == NOW
    assert row.expires_at == NOW + timedelta(hours=24)
    assert row.status == "pending"
