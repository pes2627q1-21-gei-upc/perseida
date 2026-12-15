import asyncio
import os
from pathlib import Path
from types import ModuleType

import asyncpg  # type: ignore[import-untyped]
import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory

from alembic import command
from app.infrastructure.persistence.config import DatabaseSettings


def _alembic_config() -> Config:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    return config


def test_alembic_has_single_head() -> None:
    heads = ScriptDirectory.from_config(_alembic_config()).get_heads()
    assert len(heads) == 1


def test_tg75_notification_migration_follows_content_reports() -> None:
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("e5a2c8f1b7d3")

    assert migration is not None
    assert migration.down_revision == "b7f4a2c9e815"


def test_tg97_minigame_migration_follows_user_suspension() -> None:
    # Review of PR #242: both hung from e5a2c8f1b7d3, which left two heads.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("c4e8b1f6a297")

    assert migration is not None
    assert migration.down_revision == "b7d2e5f8a031"


def test_tg97_minigame_messages_migration_follows_the_head_of_develop() -> None:
    # Every merge of develop moves it after the newest head: one head only.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("d8f2a6c3e914")

    assert migration is not None
    assert migration.down_revision == "c5e8a1f3d927"


def test_tg96_image_migration_follows_event_technical_data() -> None:
    # TG-96 hung first from e5a2c8f1b7d3 (like TG-740) and then from
    # c4d7e2a9f740 (like TG-55): each time, two heads.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("f1a96c3d2b40")

    assert migration is not None
    assert migration.down_revision == "73b992c432d4"


def test_tg741_report_image_migration_follows_follows() -> None:
    # TG-741 (#281) and TG-62 (#287) both hung from f3c6a9d2e481: two heads.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("a4d81c6e7f20")

    assert migration is not None
    assert migration.down_revision == "a7d2f4c8b913"


def test_tg67_photo_votes_migration_follows_the_minigame_messages() -> None:
    # Stacked on TG-97 (PR #285): one head.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("a7e3c9b5d214")

    assert migration is not None
    assert migration.down_revision == "d8f2a6c3e914"


def test_tg862_user_activities_migration_follows_the_daily_image_notices() -> None:
    # Review of #315: it hung from a7e3c9b5d214 like TG-864 (#308), which merged first;
    # now after the newest head of develop (TG-864 #309, d9a1c3e5f7b2): one head only.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("e4b7c2d9f150")

    assert migration is not None
    assert migration.down_revision == "d9a1c3e5f7b2"


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_postgis_migration_upgrade_downgrade() -> None:
    config = _alembic_config()
    settings = DatabaseSettings()

    async def query_database(query: str) -> object:
        connection = await asyncpg.connect(
            host=settings.postgres_host,
            port=settings.postgres_port,
            user=settings.postgres_user,
            password=settings.postgres_password,
            database=settings.postgres_db,
        )
        try:
            return await connection.fetchval(query)
        finally:
            await connection.close()

    command.downgrade(config, "base")
    try:
        command.upgrade(config, "head")
        command.upgrade(config, "head")

        version = asyncio.run(query_database("SELECT version_num FROM alembic_version"))
        postgis_version = asyncio.run(query_database("SELECT PostGIS_Version()"))
        extension_exists = asyncio.run(
            query_database(
                "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis')"
            )
        )

        assert version == ScriptDirectory.from_config(config).get_current_head()
        # TG-135 / US #45 criteri 1: el head crea les taules d'usuaris
        for table in ("users", "user_identities"):
            assert asyncio.run(query_database(f"SELECT to_regclass('public.{table}')"))
        assert postgis_version
        assert extension_exists

        command.downgrade(config, "base")
        extension_exists = asyncio.run(
            query_database(
                "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis')"
            )
        )
        assert not extension_exists
        for table in ("users", "user_identities"):
            assert (
                asyncio.run(query_database(f"SELECT to_regclass('public.{table}')"))
                is None
            )
    finally:
        command.upgrade(config, "head")


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_models_match_migrations() -> None:
    # TG-135: les taules de SQLModel i la migració no divergeixen, i les taules
    # de PostGIS (spatial_ref_sys, tiger...) no surten com a esborrables
    config = _alembic_config()
    command.upgrade(config, "head")
    command.check(config)


SNAPSHOT_QUERIES = {
    "extensions": "SELECT extname FROM pg_extension ORDER BY 1",
    "columns": """
        SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
               a.attnotnull, pg_get_expr(d.adbin, d.adrelid)
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
          AND c.relname <> 'alembic_version' AND a.attnum > 0
          AND NOT a.attisdropped
          AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE objid = c.oid
                          AND deptype = 'e')
        ORDER BY 1, 2""",
    "indexes": """
        SELECT tablename, indexname, indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND tablename <> 'alembic_version'
          AND tablename <> 'spatial_ref_sys'
        ORDER BY 1, 2""",
    "constraints": """
        SELECT c.relname, k.conname, pg_get_constraintdef(k.oid)
        FROM pg_constraint k
        JOIN pg_class c ON c.oid = k.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname <> 'alembic_version'
          AND c.relname <> 'spatial_ref_sys'
        ORDER BY 1, 2""",
}


async def _schema_snapshot() -> dict[str, list[tuple[object, ...]]]:
    settings = DatabaseSettings()
    connection = await asyncpg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password,
        database=settings.postgres_db,
    )
    try:
        return {
            name: [tuple(row) for row in await connection.fetch(query)]
            for name, query in SNAPSHOT_QUERIES.items()
        }
    finally:
        await connection.close()


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_every_revision_can_be_undone() -> None:
    # TG-360 / US #360 criteri 8: CD rollback (ADR-0025) runs `alembic downgrade`
    # to the previous image's revision, so each revision must undo cleanly.
    # WARNING: it downgrades to base; it wipes the database it points at.
    config = _alembic_config()
    revisions = list(ScriptDirectory.from_config(config).walk_revisions())

    try:
        command.downgrade(config, "base")
        for revision in reversed(revisions):
            # The history is linear (see test_alembic_has_single_head).
            previous = str(revision.down_revision or "base")
            before = asyncio.run(_schema_snapshot())

            command.upgrade(config, revision.revision)
            command.downgrade(config, previous)

            assert asyncio.run(_schema_snapshot()) == before, (
                f"downgrade of {revision.revision} does not restore the schema"
            )
            command.upgrade(config, revision.revision)
    finally:
        command.upgrade(config, "head")


async def _fetch(query: str) -> list[tuple[object, ...]]:
    settings = DatabaseSettings()
    connection = await asyncpg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password,
        database=settings.postgres_db,
    )
    try:
        return [tuple(row) for row in await connection.fetch(query)]
    finally:
        await connection.close()


def _revision_before(table: str) -> str:
    """The revision just before the one that creates ``table``."""
    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        source = Path(str(revision.module.__file__)).read_text(encoding="utf-8")
        if f'"{table}"' in source and "create_table" in source:
            return str(revision.down_revision or "base")
    raise AssertionError(f"no migration creates {table}")


# Foreign keys (with their ON DELETE action) and unique keys of the table.
EVENT_SUBSCRIPTION_KEYS = """
    SELECT k.contype::text,
           (SELECT array_agg(a.attname::text ORDER BY u.ord)
              FROM unnest(k.conkey) WITH ORDINALITY AS u(attnum, ord)
              JOIN pg_attribute a
                ON a.attrelid = k.conrelid AND a.attnum = u.attnum),
           CASE WHEN k.contype = 'f' THEN k.confrelid::regclass::text END,
           CASE WHEN k.contype = 'f' THEN k.confdeltype::text END
    FROM pg_constraint k
    WHERE k.conrelid = 'public.event_subscriptions'::regclass
      AND k.contype IN ('f', 'u')
    ORDER BY 1, 2"""


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg53_c1_migration_creates_event_subscriptions_and_undoes_it() -> None:
    # TG-53 criteri 1 (ADR-0023): FK en cascada a users i astronomical_events,
    # UNIQUE (user_id, event_id); upgrade -> downgrade -> upgrade.
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        assert asyncio.run(_fetch(EVENT_SUBSCRIPTION_KEYS)) == [
            ("f", ["event_id"], "astronomical_events", "c"),
            ("f", ["user_id"], "users", "c"),
            ("u", ["user_id", "event_id"], None, None),
        ]

        command.downgrade(config, _revision_before("event_subscriptions"))
        assert asyncio.run(
            _fetch("SELECT to_regclass('public.event_subscriptions')")
        ) == [(None,)]
    finally:
        command.upgrade(config, "head")


# Columns and keys of the push devices table (TG-73, criteri 17).
DEVICE_REGISTRATION_COLUMNS = """
    SELECT a.attname::text, format_type(a.atttypid, a.atttypmod), a.attnotnull
    FROM pg_attribute a
    WHERE a.attrelid = 'public.device_registrations'::regclass
      AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY 1"""
DEVICE_REGISTRATION_KEYS = EVENT_SUBSCRIPTION_KEYS.replace(
    "event_subscriptions", "device_registrations"
)


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg73_c17_migration_creates_device_registrations_and_undoes_it() -> None:
    # TG-73 criteri 17 (ADR-0023): FK en cascada a users, UNIQUE (token);
    # upgrade -> downgrade -> upgrade.
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        assert asyncio.run(_fetch(DEVICE_REGISTRATION_COLUMNS)) == [
            ("created_at", "timestamp with time zone", True),
            ("id", "uuid", True),
            ("platform", "text", True),
            ("token", "text", True),
            ("updated_at", "timestamp with time zone", True),
            ("user_id", "uuid", True),
        ]
        assert asyncio.run(_fetch(DEVICE_REGISTRATION_KEYS)) == [
            ("f", ["user_id"], "users", "c"),
            ("u", ["token"], None, None),
        ]

        command.downgrade(config, _revision_before("device_registrations"))
        assert asyncio.run(
            _fetch("SELECT to_regclass('public.device_registrations')")
        ) == [(None,)]

        command.upgrade(config, "head")
        assert asyncio.run(
            _fetch("SELECT to_regclass('public.device_registrations')")
        ) != [(None,)]
    finally:
        command.upgrade(config, "head")


# The GiST index on the geography expression (TG-70, criteri 2).
OBSERVATION_ZONE_INDEXES = """
    SELECT indexname, indexdef FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'observation_zones'
      AND indexname = 'ix_observation_zones_location'"""


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg70_c2_migration_creates_observation_zones_and_undoes_it() -> None:
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        [(name, definition)] = asyncio.run(_fetch(OBSERVATION_ZONE_INDEXES))
        assert "USING gist" in str(definition)
        assert "geography" in str(definition)

        command.downgrade(config, _revision_before("observation_zones"))
        assert asyncio.run(
            _fetch("SELECT to_regclass('public.observation_zones')")
        ) == [(None,)]
    finally:
        command.upgrade(config, "head")


def bortle_migration() -> ModuleType:
    """The module of the migration that adds ``bortle_class`` (TG-69)."""
    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        if hasattr(revision.module, "BORTLE_CLASSES"):
            return revision.module
    raise AssertionError("no migration adds bortle_class")


MONTSEC_ID = "01a216f3-9aea-7637-a7ce-849f35f0c0b8"


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg69_c1_migration_fills_the_bortle_class_and_undoes_it() -> None:
    # A zone stored before the migration (as in production) gets its class.
    config = _alembic_config()
    migration = bortle_migration()
    command.upgrade(config, "head")
    command.downgrade(config, str(migration.down_revision))
    try:
        asyncio.run(
            _fetch(
                "INSERT INTO observation_zones (id, name, latitude, longitude) "
                f"VALUES ('{MONTSEC_ID}', 'Observatori del Montsec', 42.05, 0.73) "
                "ON CONFLICT (id) DO NOTHING"
            )
        )
        command.upgrade(config, str(migration.revision))
        assert asyncio.run(
            _fetch(
                f"SELECT bortle_class FROM observation_zones WHERE id = '{MONTSEC_ID}'"
            )
        ) == [(migration.BORTLE_CLASSES[MONTSEC_ID],)]
        assert asyncio.run(
            _fetch(
                "SELECT is_nullable FROM information_schema.columns "
                "WHERE table_name = 'observation_zones' "
                "AND column_name = 'bortle_class'"
            )
        ) == [("NO",)]

        command.downgrade(config, str(migration.down_revision))
        assert (
            asyncio.run(
                _fetch(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'observation_zones' "
                    "AND column_name = 'bortle_class'"
                )
            )
            == []
        )
    finally:
        command.upgrade(config, "head")
        asyncio.run(_fetch(f"DELETE FROM observation_zones WHERE id = '{MONTSEC_ID}'"))


# Suspension columns of ``users`` (TG-78, criteri 1).
USER_SUSPENSION_COLUMNS = """
    SELECT a.attname::text, format_type(a.atttypid, a.atttypmod), a.attnotnull
    FROM pg_attribute a
    WHERE a.attrelid = 'public.users'::regclass
      AND a.attname IN ('suspension_reason', 'suspended_at', 'suspended_by')
      AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY 1"""
USER_SUSPENDED_BY_KEY = """
    SELECT k.confrelid::regclass::text, k.confdeltype::text
    FROM pg_constraint k
    WHERE k.conrelid = 'public.users'::regclass
      AND k.contype = 'f'
      AND k.conkey = ARRAY(
          SELECT attnum FROM pg_attribute
          WHERE attrelid = 'public.users'::regclass AND attname = 'suspended_by')"""


def _revision_adding_suspension() -> str:
    """The down revision of the migration that adds ``suspension_reason`` to users."""
    for revision in ScriptDirectory.from_config(_alembic_config()).walk_revisions():
        source = Path(str(revision.module.__file__)).read_text(encoding="utf-8")
        if '"suspension_reason"' in source and "add_column" in source:
            return str(revision.down_revision or "base")
    raise AssertionError("no migration adds suspension_reason to users")


async def _reason_is_accepted(reason: str | None) -> bool:
    """Whether ``users`` accepts a row with this reason (the insert is rolled back)."""
    settings = DatabaseSettings()
    connection = await asyncpg.connect(
        host=settings.postgres_host,
        port=settings.postgres_port,
        user=settings.postgres_user,
        password=settings.postgres_password,
        database=settings.postgres_db,
    )
    try:
        transaction = connection.transaction()
        await transaction.start()
        try:
            await connection.execute(
                "INSERT INTO users (email, suspension_reason) "
                "VALUES ('tg78-c1-check@example.test', $1)",
                reason,
            )
            return True
        except asyncpg.CheckViolationError:
            return False
        finally:
            await transaction.rollback()
    finally:
        await connection.close()


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg78_c1_migration_adds_the_suspension_columns() -> None:
    # TG-78 criteri 1: tres columnes nul·lables a users
    config = _alembic_config()
    command.upgrade(config, "head")

    assert asyncio.run(_fetch(USER_SUSPENSION_COLUMNS)) == [
        ("suspended_at", "timestamp with time zone", False),
        ("suspended_by", "uuid", False),
        ("suspension_reason", "text", False),
    ]


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg78_c1_suspended_by_references_users_and_is_nulled_on_delete() -> None:
    # TG-78 criteri 1: FK a users.id amb ON DELETE SET NULL ('n')
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_fetch(USER_SUSPENDED_BY_KEY)) == [("users", "n")]


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg78_c1_reason_check_accepts_1_to_500_characters_or_null() -> None:
    # TG-78 criteri 1: CHECK suspension_reason IS NULL OR char_length BETWEEN 1 AND 500
    command.upgrade(_alembic_config(), "head")

    assert asyncio.run(_reason_is_accepted(None))
    assert asyncio.run(_reason_is_accepted("x"))
    assert asyncio.run(_reason_is_accepted("x" * 500))
    assert not asyncio.run(_reason_is_accepted(""))
    assert not asyncio.run(_reason_is_accepted("x" * 501))


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg78_c1_migration_undoes_the_suspension_columns() -> None:
    # TG-78 criteri 1: upgrade -> downgrade -> upgrade
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        command.downgrade(config, _revision_adding_suspension())
        assert asyncio.run(_fetch(USER_SUSPENSION_COLUMNS)) == []
        assert asyncio.run(_fetch(USER_SUSPENDED_BY_KEY)) == []

        command.upgrade(config, "head")
        assert len(asyncio.run(_fetch(USER_SUSPENSION_COLUMNS))) == 3
    finally:
        command.upgrade(config, "head")


def test_tg62_follows_migration_follows_the_tg66_lww_migration() -> None:
    # TG-62: the migration that creates ``follows`` hangs from the current head
    # (f3c6a9d2e481, TG-66), so there is still one head.
    assert _revision_before("follows") == "f3c6a9d2e481"


# Check constraints of the follows table: (name, definition).
FOLLOWS_CHECKS = """
    SELECT k.conname::text, pg_get_constraintdef(k.oid)
    FROM pg_constraint k
    WHERE k.conrelid = 'public.follows'::regclass AND k.contype = 'c'
    ORDER BY 1"""
FOLLOWS_KEYS = EVENT_SUBSCRIPTION_KEYS.replace("event_subscriptions", "follows")


@pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)
def test_tg62_migration_creates_follows_and_undoes_it() -> None:
    # TG-62 (ADR-0023): FKs in cascade to users, UNIQUE (follower_id,
    # followed_id), CHECK follower_id <> followed_id; upgrade -> downgrade -> upgrade.
    config = _alembic_config()
    command.upgrade(config, "head")
    try:
        assert asyncio.run(_fetch(FOLLOWS_KEYS)) == [
            ("f", ["followed_id"], "users", "c"),
            ("f", ["follower_id"], "users", "c"),
            ("u", ["follower_id", "followed_id"], None, None),
        ]
        assert asyncio.run(_fetch(FOLLOWS_CHECKS)) == [
            ("ck_follows_not_self", "CHECK ((follower_id <> followed_id))")
        ]

        command.downgrade(config, _revision_before("follows"))
        assert asyncio.run(_fetch("SELECT to_regclass('public.follows')")) == [(None,)]
        command.upgrade(config, "head")
        assert asyncio.run(_fetch("SELECT to_regclass('public.follows')")) == [
            ("follows",)
        ]
    finally:
        command.upgrade(config, "head")


def test_tg859_post_feed_migration_follows_user_activities() -> None:
    # TG-859 (#319) and TG-862 (#313) both hung from d9a1c3e5f7b2: two heads.
    script = ScriptDirectory.from_config(_alembic_config())
    migration = script.get_revision("f8b4e2a1c9d3")

    assert migration is not None
    assert migration.down_revision == "e4b7c2d9f150"
