"""Schema of ``notification_preferences`` (TG-74, tasca 674): constraints and
migration. Every test runs in a transaction that is rolled back; each statement
that must fail runs in a savepoint so the transaction stays usable.

The generic migration tests of ``test_alembic.py`` already cover this table for
free: ``test_every_revision_can_be_undone`` (upgrade -> downgrade of every
revision restores the schema) and ``test_models_match_migrations`` (no drift
between ``NotificationPreferenceRow`` and the migration). The last test here
adds the specific upgrade -> downgrade -> upgrade of the table.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from alembic import command
from app.infrastructure.persistence.config import DatabaseSettings

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

_INSERT = text(
    "INSERT INTO notification_preferences "
    "(user_id, categories, lead_times) "
    "VALUES (:user_id, :categories, :lead_times)"
)
_VALID: dict[str, Any] = {
    "categories": ["lunar", "solar"],
    "lead_times": ["1d"],
}
SWITCHES = ("daily_image", "direct_messages", "new_followers", "photo_votes")


def _alembic_config() -> Config:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    return config


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    command.upgrade(_alembic_config(), "head")


@pytest.fixture
async def connection() -> AsyncIterator[AsyncConnection]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            transaction = await connection.begin()
            try:
                yield connection
            finally:
                await transaction.rollback()
    finally:
        await engine.dispose()


async def _user(connection: AsyncConnection) -> uuid.UUID:
    result = await connection.execute(
        text("INSERT INTO users (email) VALUES (:email) RETURNING id"),
        {"email": f"{uuid.uuid4().hex}@example.test"},
    )
    user_id: uuid.UUID = result.scalar_one()
    return user_id


async def _insert(
    connection: AsyncConnection, user_id: uuid.UUID, **values: Any
) -> None:
    await connection.execute(_INSERT, {"user_id": user_id, **_VALID, **values})


async def _count(connection: AsyncConnection, user_id: uuid.UUID) -> int:
    return int(
        (
            await connection.execute(
                text(
                    "SELECT count(*) FROM notification_preferences WHERE user_id = :u"
                ),
                {"u": user_id},
            )
        ).scalar_one()
    )


async def test_tg74_server_defaults_fill_id_and_timestamps(
    connection: AsyncConnection,
) -> None:
    user_id = await _user(connection)

    await _insert(connection, user_id)

    row = (
        await connection.execute(
            text("SELECT * FROM notification_preferences WHERE user_id = :u"),
            {"u": user_id},
        )
    ).one()
    assert row.id is not None
    assert row.created_at.tzinfo is not None
    assert row.updated_at.tzinfo is not None


async def test_tg74_a_second_row_for_the_same_user_is_rejected(
    connection: AsyncConnection,
) -> None:
    user_id = await _user(connection)
    await _insert(connection, user_id)

    with pytest.raises(IntegrityError):
        async with connection.begin_nested():
            await _insert(connection, user_id)

    assert await _count(connection, user_id) == 1


async def test_tg74_a_preference_needs_an_existing_user(
    connection: AsyncConnection,
) -> None:
    with pytest.raises(IntegrityError):
        async with connection.begin_nested():
            await _insert(connection, uuid.uuid4())


async def test_tg74_deleting_the_user_deletes_the_preference(
    connection: AsyncConnection,
) -> None:
    user_id = await _user(connection)
    await _insert(connection, user_id)

    await connection.execute(text("DELETE FROM users WHERE id = :u"), {"u": user_id})

    assert await _count(connection, user_id) == 0


@pytest.mark.parametrize(
    "values",
    [
        {"categories": ["lunar", "solar", "meteor_shower", "launch"]},
        {"categories": []},
        {"lead_times": ["1h", "1d", "7d"]},
        {"lead_times": []},
    ],
)
async def test_tg74_valid_values_are_accepted(
    connection: AsyncConnection, values: dict[str, Any]
) -> None:
    user_id = await _user(connection)

    await _insert(connection, user_id, **values)

    assert await _count(connection, user_id) == 1


@pytest.mark.parametrize(
    "values",
    [
        {"categories": ["lunar", "comet"]},
        {"categories": ["LUNAR"]},
        {"lead_times": ["2d"]},
        {"lead_times": ["1d", "30m"]},
    ],
    ids=["unknown-category", "uppercase-category", "unknown-lead", "one-unknown-lead"],
)
async def test_tg74_unknown_categories_and_lead_times_are_rejected(
    connection: AsyncConnection, values: dict[str, Any]
) -> None:
    user_id = await _user(connection)

    with pytest.raises(IntegrityError):
        async with connection.begin_nested():
            await _insert(connection, user_id, **values)


async def test_tg875_the_switches_are_on_when_not_given(
    connection: AsyncConnection,
) -> None:
    user_id = await _user(connection)

    await _insert(connection, user_id)

    row = (
        await connection.execute(
            text("SELECT * FROM notification_preferences WHERE user_id = :u"),
            {"u": user_id},
        )
    ).one()
    assert [row._mapping[name] for name in SWITCHES] == [True] * len(SWITCHES)


@pytest.mark.parametrize("switch", SWITCHES)
async def test_tg875_a_switch_cannot_be_null(
    connection: AsyncConnection, switch: str
) -> None:
    user_id = await _user(connection)
    await _insert(connection, user_id)

    with pytest.raises(IntegrityError):
        async with connection.begin_nested():
            await connection.execute(
                text(
                    f"UPDATE notification_preferences SET {switch} = NULL"
                    " WHERE user_id = :u"
                ),
                {"u": user_id},
            )


async def _fetch(query: str) -> list[tuple[object, ...]]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.connect() as connection:
            return [tuple(row) for row in await connection.exec_driver_sql(query)]
    finally:
        await engine.dispose()


def _revision_before(table: str) -> str:
    """The revision just before the one that creates ``table``."""
    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        source = Path(str(revision.module.__file__)).read_text(encoding="utf-8")
        if f'"{table}"' in source and "create_table" in source:
            return str(revision.down_revision or "base")
    raise AssertionError(f"no migration creates {table}")


NOTIFICATION_PREFERENCE_KEYS = """
    SELECT k.contype::text,
           (SELECT array_agg(a.attname::text ORDER BY u.ord)
              FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a
                ON a.attrelid = k.conrelid AND a.attnum = u.attnum),
           CASE WHEN k.contype = 'f' THEN k.confrelid::regclass::text END,
           CASE WHEN k.contype = 'f' THEN k.confdeltype::text END
    FROM pg_constraint k
    WHERE k.conrelid = 'public.notification_preferences'::regclass
      AND k.contype IN ('f', 'u')
    ORDER BY 1, 2"""


def test_tg74_migration_creates_notification_preferences_and_undoes_it() -> None:
    # upgrade -> downgrade -> upgrade; the revision name is not hard-coded.
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        assert asyncio.run(_fetch(NOTIFICATION_PREFERENCE_KEYS)) == [
            ("f", ["user_id"], "users", "c"),
            ("u", ["user_id"], None, None),
        ]

        command.downgrade(config, _revision_before("notification_preferences"))
        assert asyncio.run(
            _fetch("SELECT to_regclass('public.notification_preferences')")
        ) == [(None,)]

        command.upgrade(config, "head")
        assert asyncio.run(
            _fetch("SELECT to_regclass('public.notification_preferences')")
        ) != [(None,)]
    finally:
        command.upgrade(config, "head")


COLUMNS = """
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'notification_preferences'"""


async def _execute(query: str) -> None:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        async with engine.begin() as connection:
            await connection.exec_driver_sql(query)
    finally:
        await engine.dispose()


def _revision_before_column(column: str) -> str:
    """The revision just before the one that adds ``column``."""
    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        source = Path(str(revision.module.__file__)).read_text(encoding="utf-8")
        if f'"{column}"' in source and "add_column" in source:
            return str(revision.down_revision)
    raise AssertionError(f"no migration adds {column}")


def test_tg875_migration_swaps_the_location_for_the_switches_and_back() -> None:
    config = _alembic_config()
    previous = _revision_before_column("new_followers")
    location = {"latitude", "longitude", "radius_km"}
    email = f"{uuid.uuid4().hex}@example.test"
    try:
        command.downgrade(config, previous)
        assert location <= {name for (name,) in asyncio.run(_fetch(COLUMNS))}
        asyncio.run(_execute(f"INSERT INTO users (email) VALUES ('{email}')"))
        asyncio.run(
            _execute(
                "INSERT INTO notification_preferences"
                " (user_id, categories, lead_times, latitude, longitude, radius_km)"
                " SELECT id, ARRAY['lunar'], ARRAY['1d'], 41.0, 2.0, 50"
                f" FROM users WHERE email = '{email}'"
            )
        )

        command.upgrade(config, "head")

        columns = {name for (name,) in asyncio.run(_fetch(COLUMNS))}
        assert location.isdisjoint(columns)
        assert set(SWITCHES) <= columns
        # The preference saved before the migration stays, with every switch on.
        assert asyncio.run(
            _fetch(
                f"SELECT {', '.join(SWITCHES)} FROM notification_preferences p"
                f" JOIN users u ON u.id = p.user_id WHERE u.email = '{email}'"
            )
        ) == [(True,) * len(SWITCHES)]

        command.downgrade(config, previous)
        columns = {name for (name,) in asyncio.run(_fetch(COLUMNS))}
        assert location <= columns
        assert set(SWITCHES).isdisjoint(columns)
    finally:
        command.upgrade(config, "head")
        asyncio.run(_execute(f"DELETE FROM users WHERE email = '{email}'"))
