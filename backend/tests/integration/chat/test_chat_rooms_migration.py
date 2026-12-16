"""Migration that generalises the chat rooms to outings (TG-668, PR 4), against
PostgreSQL for real (ADR-0024).

Contract of the migration ``c9a4e7d1b538_generalize_chat_rooms`` (down revision
``b7d3f1a9c205``, the one of the outing participants):

* ``event_chat_rooms`` is renamed ``chat_rooms``; its rows (and the messages that
  hang from them) are kept untouched, with the same ids.
* ``event_id`` becomes nullable and ``outing_id`` (uuid, nullable, FK to
  ``outings`` ON DELETE CASCADE, UNIQUE) is added.
* CHECK ``ck_chat_rooms_exactly_one_target``: exactly one of the two is set.
* The FK of ``chat_messages.room_id`` is named
  ``fk_chat_messages_room_id_chat_rooms`` and keeps ON DELETE CASCADE.
* The downgrade drops the rooms of outings (they have no place in the old
  schema; their messages go with them by the cascade) and gives the old table
  and constraints back, with the rooms of events intact.

The migration must not use ``create_table`` with the literal ``"event_chat_rooms"``:
``_revision_before("event_chat_rooms")`` of the TG-448 tests looks for the
revision that creates it.
"""

import asyncio
import os
import uuid

import asyncpg  # type: ignore[import-untyped]
import pytest
from alembic.script import Script, ScriptDirectory

from alembic import command
from tests.integration.test_alembic import _alembic_config, _fetch

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

REVISION = "c9a4e7d1b538"
PREVIOUS = "b7d3f1a9c205"

COLUMNS = """
    SELECT column_name::text, data_type::text, is_nullable::text
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = '{table}'
      AND column_name IN ('event_id', 'outing_id')
    ORDER BY column_name"""
KEY_NAMES = """
    SELECT conname::text FROM pg_constraint
    WHERE conrelid = 'public.{table}'::regclass AND contype IN ('p', 'u', 'f', 'c')
    ORDER BY conname"""
CONSTRAINT_NAMES = """
    SELECT conname::text, contype::text FROM pg_constraint
    WHERE conrelid = 'public.{table}'::regclass AND contype IN ('c', 'f')
    ORDER BY conname"""


def _revision() -> Script:
    revision = ScriptDirectory.from_config(_alembic_config()).get_revision(REVISION)
    assert revision is not None
    return revision


def _ids() -> dict[str, str]:
    return {name: str(uuid.uuid7()) for name in ("user", "event", "outing", "room")}


def _seed_event_room(ids: dict[str, str], table: str) -> None:
    for statement in (
        f"INSERT INTO users (id, email) VALUES ('{ids['user']}', "
        f"'tg668-{ids['user']}@example.test') RETURNING id",
        "INSERT INTO astronomical_events (id, source, external_id, title, summary,"
        " category, starts_at, ends_at) VALUES"
        f" ('{ids['event']}', 'catalog', 'tg668-{ids['event']}', 'Event', 'Summary',"
        " 'lunar', now(), now() + interval '1 hour') RETURNING id",
        f"INSERT INTO {table} (id, event_id, created_at) VALUES"
        f" ('{ids['room']}', '{ids['event']}', '2026-01-02 03:04:05+00')"
        " RETURNING id",
    ):
        asyncio.run(_fetch(statement))


def _clean(ids: dict[str, str]) -> None:
    for statement in (
        f"DELETE FROM outings WHERE id = '{ids['outing']}' RETURNING id",
        f"DELETE FROM astronomical_events WHERE id = '{ids['event']}' RETURNING id",
        f"DELETE FROM users WHERE id = '{ids['user']}' RETURNING id",
    ):
        asyncio.run(_fetch(statement))


def test_tg668_m1_the_migration_follows_the_outing_participants_one() -> None:
    assert _revision().down_revision == PREVIOUS


def test_tg668_m2_the_table_is_renamed_and_the_old_name_is_gone() -> None:
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(
        _fetch(
            "SELECT to_regclass('public.chat_rooms')::text,"
            " to_regclass('public.event_chat_rooms')::text"
        )
    ) == [("chat_rooms", None)]


def test_tg668_m3_event_id_is_nullable_and_outing_id_is_a_nullable_uuid() -> None:
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(COLUMNS.format(table="chat_rooms"))) == [
        ("event_id", "uuid", "YES"),
        ("outing_id", "uuid", "YES"),
    ]


def test_tg668_m4_the_constraints_have_their_stable_names() -> None:
    command.upgrade(_alembic_config(), "head")

    # the names follow the naming convention of the metadata, so that
    # autogenerate finds no difference between the tables and the migrations
    names = {
        row[0] for row in asyncio.run(_fetch(KEY_NAMES.format(table="chat_rooms")))
    }
    assert names == {
        "pk_chat_rooms",
        "uq_chat_rooms_event_id",
        "uq_chat_rooms_outing_id",
        "fk_chat_rooms_event_id_astronomical_events",
        "fk_chat_rooms_outing_id_outings",
        "ck_chat_rooms_exactly_one_target",
    }
    messages = {
        row[0]
        for row in asyncio.run(_fetch(CONSTRAINT_NAMES.format(table="chat_messages")))
    }
    assert "fk_chat_messages_room_id_chat_rooms" in messages
    assert "fk_chat_messages_room_id_event_chat_rooms" not in messages


@pytest.mark.parametrize("both", [False, True], ids=["none", "both"])
def test_tg668_m5_a_room_needs_exactly_one_of_event_and_outing(both: bool) -> None:
    command.upgrade(_alembic_config(), "head")
    ids = _ids()
    try:
        _seed_event_room(ids, "chat_rooms")  # the valid one: only an event
        asyncio.run(
            _fetch(
                f"INSERT INTO outings (id, author_id, title, description, starts_at,"
                f" ends_at, latitude, longitude) VALUES ('{ids['outing']}',"
                f" '{ids['user']}', 'Outing', '', now(), now() + interval '1 hour',"
                f" 42.0, 0.7) RETURNING id"
            )
        )
        columns, values = (
            (
                "id, event_id, outing_id",
                f"'{uuid.uuid7()}', '{ids['event']}', '{ids['outing']}'",
            )
            if both
            else ("id", f"'{uuid.uuid7()}'")
        )

        with pytest.raises(asyncpg.exceptions.CheckViolationError) as error:
            asyncio.run(
                _fetch(
                    f"INSERT INTO chat_rooms ({columns}) VALUES ({values}) RETURNING id"
                )
            )

        assert "ck_chat_rooms_exactly_one_target" in str(error.value)
    finally:
        _clean(ids)


def test_tg668_m6_a_room_of_an_outing_is_unique_and_goes_with_the_outing() -> None:
    command.upgrade(_alembic_config(), "head")
    ids = _ids()
    try:
        _seed_event_room(ids, "chat_rooms")
        asyncio.run(
            _fetch(
                f"INSERT INTO outings (id, author_id, title, description, starts_at,"
                f" ends_at, latitude, longitude) VALUES ('{ids['outing']}',"
                f" '{ids['user']}', 'Outing', '', now(), now() + interval '1 hour',"
                f" 42.0, 0.7) RETURNING id"
            )
        )
        insert_room = (
            "INSERT INTO chat_rooms (id, outing_id) VALUES ('{room}', '{outing}')"
            " RETURNING id"
        )
        asyncio.run(_fetch(insert_room.format(room=uuid.uuid7(), outing=ids["outing"])))

        with pytest.raises(asyncpg.exceptions.UniqueViolationError):
            asyncio.run(
                _fetch(insert_room.format(room=uuid.uuid7(), outing=ids["outing"]))
            )

        asyncio.run(
            _fetch(f"DELETE FROM outings WHERE id = '{ids['outing']}' RETURNING id")
        )
        assert asyncio.run(
            _fetch(
                f"SELECT count(*) FROM chat_rooms WHERE outing_id = '{ids['outing']}'"
            )
        ) == [(0,)]
    finally:
        _clean(ids)


def test_tg668_m7_the_rooms_and_messages_of_events_survive_the_upgrade() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    command.downgrade(config, PREVIOUS)
    ids = _ids()
    message = str(uuid.uuid7())
    key = str(uuid.uuid4())
    try:
        _seed_event_room(ids, "event_chat_rooms")
        asyncio.run(
            _fetch(
                "INSERT INTO chat_messages (id, room_id, author_id, text,"
                " client_message_id) VALUES"
                f" ('{message}', '{ids['room']}', '{ids['user']}', 'abans', '{key}')"
                " RETURNING id"
            )
        )

        command.upgrade(config, "head")

        assert asyncio.run(
            _fetch(
                "SELECT id::text, event_id::text, outing_id::text,"
                " created_at = '2026-01-02 03:04:05+00'::timestamptz"
                f" FROM chat_rooms WHERE id = '{ids['room']}'"
            )
        ) == [(ids["room"], ids["event"], None, True)]
        assert asyncio.run(
            _fetch(
                "SELECT m.text FROM chat_messages m JOIN chat_rooms r"
                f" ON r.id = m.room_id WHERE m.id = '{message}'"
            )
        ) == [("abans",)]
    finally:
        command.upgrade(config, "head")
        _clean(ids)


def test_tg668_m8_the_downgrade_drops_outing_rooms_and_keeps_event_rooms() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    ids = _ids()
    outing_room = str(uuid.uuid7())
    try:
        _seed_event_room(ids, "chat_rooms")
        asyncio.run(
            _fetch(
                f"INSERT INTO outings (id, author_id, title, description, starts_at,"
                f" ends_at, latitude, longitude) VALUES ('{ids['outing']}',"
                f" '{ids['user']}', 'Outing', '', now(), now() + interval '1 hour',"
                f" 42.0, 0.7) RETURNING id"
            )
        )
        asyncio.run(
            _fetch(
                f"INSERT INTO chat_rooms (id, outing_id) VALUES ('{outing_room}',"
                f" '{ids['outing']}') RETURNING id"
            )
        )

        command.downgrade(config, PREVIOUS)

        assert asyncio.run(_fetch("SELECT to_regclass('public.chat_rooms')::text")) == [
            (None,)
        ]
        assert asyncio.run(
            _fetch(
                f"SELECT id::text, event_id::text FROM event_chat_rooms"
                f" WHERE id IN ('{ids['room']}', '{outing_room}')"
            )
        ) == [(ids["room"], ids["event"])]
        assert {
            row[0]
            for row in asyncio.run(_fetch(KEY_NAMES.format(table="event_chat_rooms")))
        } == {
            "pk_event_chat_rooms",
            "uq_event_chat_rooms_event_id",
            "fk_event_chat_rooms_event_id_astronomical_events",
        }
        assert asyncio.run(_fetch(CONSTRAINT_NAMES.format(table="chat_messages"))) == [
            ("ck_chat_messages_text_length", "c"),
            ("fk_chat_messages_author_id_users", "f"),
            ("fk_chat_messages_room_id_event_chat_rooms", "f"),
        ]
        assert asyncio.run(_fetch(COLUMNS.format(table="event_chat_rooms"))) == [
            ("event_id", "uuid", "NO")
        ]
    finally:
        command.upgrade(config, "head")
        _clean(ids)


def test_tg668_m9_the_downgrade_works_with_messages_in_the_outing_room() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    ids = _ids()
    outing_room = str(uuid.uuid7())
    event_message, outing_message = str(uuid.uuid7()), str(uuid.uuid7())
    try:
        _seed_event_room(ids, "chat_rooms")
        for statement in (
            "INSERT INTO outings (id, author_id, title, description, starts_at,"
            f" ends_at, latitude, longitude) VALUES ('{ids['outing']}',"
            f" '{ids['user']}', 'Outing', '', now(), now() + interval '1 hour',"
            " 42.0, 0.7) RETURNING id",
            f"INSERT INTO chat_rooms (id, outing_id) VALUES ('{outing_room}',"
            f" '{ids['outing']}') RETURNING id",
            "INSERT INTO chat_messages (id, room_id, author_id, text,"
            " client_message_id) VALUES"
            f" ('{event_message}', '{ids['room']}', '{ids['user']}', 'event',"
            f" '{uuid.uuid4()}') RETURNING id",
            "INSERT INTO chat_messages (id, room_id, author_id, text,"
            " client_message_id) VALUES"
            f" ('{outing_message}', '{outing_room}', '{ids['user']}', 'outing',"
            f" '{uuid.uuid4()}') RETURNING id",
        ):
            asyncio.run(_fetch(statement))

        # The messages of the outing room must not stay orphaned (nor block the
        # foreign key that is created again): they go with their room.
        command.downgrade(config, PREVIOUS)

        assert asyncio.run(
            _fetch(
                "SELECT id::text FROM chat_messages"
                f" WHERE id IN ('{event_message}', '{outing_message}')"
            )
        ) == [(event_message,)]
    finally:
        command.upgrade(config, "head")
        _clean(ids)
