"""``SqlUserAdminRepository`` on PostgreSQL (TG-78, admin user list and suspension).

Order of the list: ``created_at`` descending, then ``id`` descending; the cursor is
exclusive. ``SqlUserAdminRepository`` and ``UserCursor`` are imported inside the
fixtures/helpers so a missing implementation fails each test, not the collection.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from alembic import command
from app.domain.users.models import AccountStatus, Role, User
from app.infrastructure.persistence.config import DatabaseSettings
from app.infrastructure.users.repository import SqlUserRepository

pytestmark = pytest.mark.skipif(
    not os.getenv("POSTGRES_HOST"),
    reason="PostgreSQL integration test requires POSTGRES_HOST",
)

T1 = datetime(2031, 3, 3, 12, 0, 0, 123456, tzinfo=UTC)
T2 = T1 - timedelta(days=1)
T3 = T1 - timedelta(days=2)


@pytest.fixture(scope="module", autouse=True)
def _schema_at_head() -> None:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    config.set_main_option("script_location", str(backend_dir / "alembic"))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "head")


class _Seeder:
    """Inserts accounts with SQL and removes only the ones it inserted."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.tag = uuid.uuid4().hex[:12]
        self.ids: list[uuid.UUID] = []

    async def add(
        self,
        name: str | None,
        *,
        created_at: datetime = T1,
        id: uuid.UUID | None = None,
        email: str | None = None,
        role: str = "user",
        status: str = "active",
        deleted_at: datetime | None = None,
        suspended_by: uuid.UUID | None = None,
    ) -> uuid.UUID:
        user_id = id or uuid.uuid7()
        self.ids.append(user_id)
        suspended = status == "suspended"
        async with self.engine.begin() as connection:
            await connection.execute(
                text(
                    "INSERT INTO users (id, email, display_name, role, status, "
                    "created_at, deleted_at, suspension_reason, suspended_at, "
                    "suspended_by) VALUES (:id, :email, :name, :role, :status, "
                    ":created_at, :deleted_at, :reason, :suspended_at, :by)"
                ),
                {
                    "id": user_id,
                    "email": email or f"{self.tag}-{user_id.hex}@example.test",
                    "name": name,
                    "role": role,
                    "status": status,
                    "created_at": created_at,
                    "deleted_at": deleted_at,
                    "reason": "Spam" if suspended else None,
                    "suspended_at": created_at if suspended else None,
                    "by": suspended_by,
                },
            )
            await connection.execute(
                text(
                    "INSERT INTO user_identities (provider, subject, user_id) "
                    "VALUES ('google', :sub, :id)"
                ),
                {"sub": f"sub-{user_id.hex}", "id": user_id},
            )
        return user_id

    async def clean(self) -> None:
        async with self.engine.begin() as connection:
            for user_id in self.ids:
                await connection.execute(
                    text("DELETE FROM user_identities WHERE user_id = :id"),
                    {"id": user_id},
                )
                await connection.execute(
                    text("DELETE FROM users WHERE id = :id"), {"id": user_id}
                )


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(DatabaseSettings().database_url)
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
async def seed(engine: AsyncEngine) -> AsyncIterator[_Seeder]:
    seeder = _Seeder(engine)
    try:
        yield seeder
    finally:
        await seeder.clean()


@pytest.fixture
def repo(engine: AsyncEngine) -> Any:
    from app.infrastructure.users.repository import SqlUserAdminRepository

    return SqlUserAdminRepository(async_sessionmaker(engine, expire_on_commit=False))


@pytest.fixture
def users(engine: AsyncEngine) -> SqlUserRepository:
    return SqlUserRepository(async_sessionmaker(engine, expire_on_commit=False))


def _query(**fields: Any) -> Any:
    from app.domain.users.ports import UserListQuery

    return UserListQuery(**fields)


def _cursor(created_at: datetime, user_id: uuid.UUID) -> Any:
    from app.domain.users.ports import UserCursor

    return UserCursor(created_at=created_at, id=user_id)


def _ids(page: Any) -> list[uuid.UUID]:
    return [user.id for user in page.items]


# --- list: order, cursor, limit -------------------------------------------------


async def test_list_orders_by_created_at_then_id_descending(
    repo: Any, seed: _Seeder
) -> None:
    # TG-78: ordre created_at DESC, id DESC
    older = await seed.add("n", created_at=T3)
    tied = sorted([uuid.uuid7() for _ in range(3)])
    for user_id in tied:
        await seed.add("n", created_at=T2, id=user_id)
    newest = await seed.add("n", created_at=T1)

    page = await repo.list_users(_query(q=seed.tag, limit=50))

    assert _ids(page) == [newest, *reversed(tied), older]
    assert page.next_cursor is None


async def test_list_returns_at_most_limit_and_the_cursor_of_the_last_item(
    repo: Any, seed: _Seeder
) -> None:
    # TG-78: next_cursor = UserCursor de l'últim element retornat
    ids = [await seed.add("n", created_at=T1 - timedelta(hours=h)) for h in range(3)]

    page = await repo.list_users(_query(q=seed.tag, limit=2))

    assert _ids(page) == ids[:2]
    assert page.next_cursor == _cursor(T1 - timedelta(hours=1), ids[1])


async def test_list_has_no_next_cursor_when_the_page_is_exactly_full(
    repo: Any, seed: _Seeder
) -> None:
    for hours in range(3):
        await seed.add("n", created_at=T1 - timedelta(hours=hours))

    page = await repo.list_users(_query(q=seed.tag, limit=3))

    assert len(page.items) == 3
    assert page.next_cursor is None


async def test_list_cursor_is_exclusive(repo: Any, seed: _Seeder) -> None:
    ids = [await seed.add("n", created_at=T1 - timedelta(hours=h)) for h in range(4)]

    page = await repo.list_users(
        _query(q=seed.tag, limit=10, cursor=_cursor(T1 - timedelta(hours=1), ids[1]))
    )

    assert _ids(page) == ids[2:]


async def test_list_pages_with_tied_created_at_neither_repeat_nor_skip(
    repo: Any, seed: _Seeder
) -> None:
    # TG-78: empat de created_at entre pàgines
    tied = sorted([uuid.uuid7() for _ in range(5)])
    for user_id in tied:
        await seed.add("n", created_at=T2, id=user_id)
    last = await seed.add("n", created_at=T3)
    expected = [*reversed(tied), last]

    seen: list[uuid.UUID] = []
    cursor = None
    for _ in range(10):
        page = await repo.list_users(_query(q=seed.tag, limit=2, cursor=cursor))
        seen.extend(_ids(page))
        cursor = page.next_cursor
        if cursor is None:
            break

    assert seen == expected


async def test_list_excludes_deleted_accounts(repo: Any, seed: _Seeder) -> None:
    kept = await seed.add("n")
    await seed.add("n", deleted_at=T1)

    page = await repo.list_users(_query(q=seed.tag, limit=50))

    assert _ids(page) == [kept]


# --- list: filters --------------------------------------------------------------


async def test_list_q_matches_email_and_display_name_partially_ignoring_case(
    repo: Any, seed: _Seeder
) -> None:
    token_email, token_name = uuid.uuid4().hex, uuid.uuid4().hex
    by_email = await seed.add("Zed", email=f"ada.{token_email}@example.test")
    by_name = await seed.add(f"Ada LOVELACE {token_name}")
    await seed.add("Grace")

    by_part_of_email = await repo.list_users(_query(q=token_email[2:20].upper()))
    by_part_of_name = await repo.list_users(_query(q=f"lovelace {token_name[:9]}"))

    assert _ids(by_part_of_email) == [by_email]
    assert _ids(by_part_of_name) == [by_name]


@pytest.mark.parametrize(
    ("literal", "decoy"),
    [("100%", "100x"), ("a_b", "axb"), ("a\\b", "ab"), ("50%_\\", "50xxx")],
)
async def test_list_q_treats_like_wildcards_and_backslash_as_literals(
    repo: Any, seed: _Seeder, literal: str, decoy: str
) -> None:
    # ADR-0024: %, _ i \ no són comodins
    exact = await seed.add(f"{seed.tag}{literal}")
    await seed.add(f"{seed.tag}{decoy}")

    page = await repo.list_users(_query(q=f"{seed.tag}{literal}"))

    assert _ids(page) == [exact]


async def test_list_q_with_a_trailing_backslash_does_not_fail(
    repo: Any, seed: _Seeder
) -> None:
    exact = await seed.add(f"{seed.tag}x\\")

    page = await repo.list_users(_query(q=f"{seed.tag}x\\"))

    assert _ids(page) == [exact]


@pytest.mark.parametrize("q", [None, ""])
async def test_list_without_a_useful_q_does_not_filter(
    repo: Any, seed: _Seeder, q: str | None
) -> None:
    mine = await seed.add("n")

    page = await repo.list_users(_query(q=q, limit=200))

    assert mine in _ids(page)


async def test_list_q_with_sql_injection_is_inert(
    repo: Any, seed: _Seeder, engine: AsyncEngine
) -> None:
    mine = await seed.add("n")

    page = await repo.list_users(_query(q="'; DROP TABLE users;--"))

    assert page.items == []
    assert mine in _ids(await repo.list_users(_query(q=seed.tag)))


async def test_list_filters_by_status_and_role_combined_with_q(
    repo: Any, seed: _Seeder
) -> None:
    suspended_mod = await seed.add("n", status="suspended", role="moderator")
    await seed.add("n", status="suspended", role="user")
    await seed.add("n", status="active", role="moderator")
    await seed.add("n", status="banned", role="user")

    by_status = await repo.list_users(
        _query(q=seed.tag, status=AccountStatus.SUSPENDED)
    )
    by_role = await repo.list_users(_query(q=seed.tag, role=Role.MODERATOR))
    both = await repo.list_users(
        _query(q=seed.tag, status=AccountStatus.SUSPENDED, role=Role.MODERATOR)
    )

    assert len(by_status.items) == 2
    assert {user.status for user in by_status.items} == {AccountStatus.SUSPENDED}
    assert len(by_role.items) == 2
    assert {user.role for user in by_role.items} == {Role.MODERATOR}
    assert _ids(both) == [suspended_mod]


async def test_list_items_carry_google_sub_and_the_suspension_fields(
    repo: Any, seed: _Seeder
) -> None:
    admin = await seed.add("n", role="admin")
    suspended = await seed.add("n", status="suspended", suspended_by=admin)

    page = await repo.list_users(_query(q=seed.tag, status=AccountStatus.SUSPENDED))

    [item] = page.items
    assert item.id == suspended
    assert item.google_sub == f"sub-{suspended.hex}"
    assert item.suspension_reason == "Spam"
    assert item.suspended_at == T1
    assert item.suspended_by == admin


# --- list: name of whoever suspended (TG-78 criteri 12) ---------------------------


async def test_list_resolves_the_suspender_names_in_one_query(
    repo: Any, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 criteri 12: mapping id de l'admin -> display_name, sense N+1
    ada = await seed.add("Ada Admin", role="admin")
    grace = await seed.add("Grace Admin", role="admin")
    by_ada = await seed.add("n", status="suspended", suspended_by=ada)
    by_ada_too = await seed.add("n", status="suspended", suspended_by=ada)
    by_grace = await seed.add("n", status="suspended", suspended_by=grace)
    statements: list[str] = []

    def count(*args: Any) -> None:
        statements.append(args[2])

    event.listen(engine.sync_engine, "before_cursor_execute", count)
    try:
        page = await repo.list_users(
            _query(q=seed.tag, status=AccountStatus.SUSPENDED, limit=50)
        )
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", count)

    assert {by_ada, by_ada_too, by_grace} == set(_ids(page))
    assert page.suspended_by_names == {ada: "Ada Admin", grace: "Grace Admin"}
    assert len(statements) == 1


async def test_list_suspender_name_is_none_when_the_admin_has_no_name(
    repo: Any, seed: _Seeder
) -> None:
    nameless = await seed.add(None, role="admin")
    await seed.add("n", status="suspended", suspended_by=nameless)

    page = await repo.list_users(_query(q=seed.tag, status=AccountStatus.SUSPENDED))

    assert page.suspended_by_names == {nameless: None}


async def test_list_has_no_suspender_name_when_the_admin_was_deleted(
    repo: Any, seed: _Seeder, engine: AsyncEngine
) -> None:
    # FK ON DELETE SET NULL: suspended_by és NULL, no hi ha clau al mapping
    admin = await seed.add("Gone Admin", role="admin")
    suspended = await seed.add("n", status="suspended", suspended_by=admin)
    async with engine.begin() as connection:
        await connection.execute(
            text("DELETE FROM user_identities WHERE user_id = :id"), {"id": admin}
        )
        await connection.execute(
            text("DELETE FROM users WHERE id = :id"), {"id": admin}
        )

    page = await repo.list_users(_query(q=seed.tag, status=AccountStatus.SUSPENDED))

    [item] = page.items
    assert item.id == suspended
    assert item.suspended_by is None
    assert page.suspended_by_names == {}


async def test_list_suspender_names_only_cover_the_items_of_the_page(
    repo: Any, seed: _Seeder
) -> None:
    ada = await seed.add("Ada Admin", role="admin", created_at=T3)
    grace = await seed.add("Grace Admin", role="admin", created_at=T3)
    first = await seed.add("n", status="suspended", suspended_by=ada, created_at=T1)
    await seed.add("n", status="suspended", suspended_by=grace, created_at=T2)
    await seed.add("n", created_at=T2 - timedelta(hours=1))

    page = await repo.list_users(_query(q=seed.tag, limit=1))

    assert _ids(page) == [first]
    assert page.suspended_by_names == {ada: "Ada Admin"}


async def test_list_has_no_suspender_names_for_active_accounts(
    repo: Any, seed: _Seeder
) -> None:
    await seed.add("Ada Admin", role="admin")
    await seed.add("n")

    page = await repo.list_users(_query(q=seed.tag, limit=50))

    assert page.suspended_by_names == {}


# --- save_suspension ------------------------------------------------------------


def _new_user() -> User:
    unique = uuid.uuid4().hex
    return User.create(google_sub=f"sub-{unique}", email=f"{unique}@example.test")


async def test_save_suspension_persists_and_get_by_id_reads_it_back(
    repo: Any, users: SqlUserRepository, seed: _Seeder
) -> None:
    admin = await users.add(_new_user())
    user = await users.add(_new_user())
    seed.ids.extend([admin.id, user.id])
    at = datetime(2026, 11, 5, 10, 30, 15, 123456, tzinfo=UTC)
    suspended = user.suspend("Spam repetit", admin.id, at)

    saved = await repo.save_suspension(suspended, AccountStatus.ACTIVE)

    assert saved is True
    assert await users.get_by_id(user.id) == suspended


async def test_save_suspension_of_a_reactivated_user_clears_the_fields(
    repo: Any, users: SqlUserRepository, seed: _Seeder
) -> None:
    admin = await users.add(_new_user())
    user = await users.add(_new_user())
    seed.ids.extend([admin.id, user.id])
    suspended = user.suspend("Spam", admin.id, datetime(2026, 11, 5, tzinfo=UTC))
    assert await repo.save_suspension(suspended, AccountStatus.ACTIVE) is True

    saved = await repo.save_suspension(suspended.reactivate(), AccountStatus.SUSPENDED)

    assert saved is True

    stored = await users.get_by_id(user.id)
    assert stored == user
    assert stored is not None
    assert stored.status is AccountStatus.ACTIVE
    assert stored.suspension_reason is None
    assert stored.suspended_at is None
    assert stored.suspended_by is None


async def test_save_suspension_only_touches_the_status_and_suspension_fields(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    admin = await users.add(_new_user())
    moderator_id = await seed.add("Mod", role="moderator", status="active")
    bystander_id = await seed.add("Other")
    seed.ids.append(admin.id)
    moderator = await users.get_by_id(moderator_id)
    bystander_before = await users.get_by_id(bystander_id)
    assert moderator is not None
    suspended = moderator.suspend("Spam", admin.id, datetime(2026, 11, 5, tzinfo=UTC))
    # A stale in-memory deleted_at must never be written by this method.
    tampered = suspended.model_copy(
        update={"deleted_at": T1, "role": Role.ADMIN, "display_name": "Changed"}
    )

    assert await repo.save_suspension(tampered, AccountStatus.ACTIVE) is True

    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text(
                    "SELECT role, deleted_at, display_name, status "
                    "FROM users WHERE id = :id"
                ),
                {"id": moderator_id},
            )
        ).one()
    assert tuple(row) == ("moderator", None, "Mod", "suspended")
    assert await users.get_by_id(bystander_id) == bystander_before


async def test_deleting_the_suspending_admin_nulls_suspended_by_only(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78: FK ON DELETE SET NULL
    admin = await users.add(_new_user())
    user = await users.add(_new_user())
    seed.ids.extend([admin.id, user.id])
    assert (
        await repo.save_suspension(
            user.suspend("Spam", admin.id, T1), AccountStatus.ACTIVE
        )
        is True
    )

    async with engine.begin() as connection:
        await connection.execute(
            text("DELETE FROM user_identities WHERE user_id = :id"), {"id": admin.id}
        )
        await connection.execute(
            text("DELETE FROM users WHERE id = :id"), {"id": admin.id}
        )

    stored = await users.get_by_id(user.id)
    assert stored is not None
    assert stored.status is AccountStatus.SUSPENDED
    assert stored.suspension_reason == "Spam"
    assert stored.suspended_at == T1
    assert stored.suspended_by is None


# --- save_suspension: conditional update (review A) -----------------------------

_COLUMNS = (
    "status, suspension_reason, suspended_at, suspended_by, deleted_at, role, "
    "display_name"
)


async def _row(engine: AsyncEngine, user_id: uuid.UUID) -> tuple[Any, ...] | None:
    async with engine.connect() as connection:
        row = (
            await connection.execute(
                text(f"SELECT {_COLUMNS} FROM users WHERE id = :id"),  # noqa: S608
                {"id": user_id},
            )
        ).one_or_none()
    return None if row is None else tuple(row)


def _as_suspended(user: User, by: uuid.UUID, reason: str = "Nou motiu") -> User:
    """The user as the service would hand it over, whatever its current status."""
    return user.model_copy(
        update={
            "status": AccountStatus.SUSPENDED,
            "suspension_reason": reason,
            "suspended_at": T1,
            "suspended_by": by,
        }
    )


async def test_save_suspension_returns_false_and_writes_nothing_if_the_status_changed(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): ja suspès a la BD (un altre admin ha guanyat) -> False i
    # el motiu original queda intacte
    admin = await users.add(_new_user())
    seed.ids.append(admin.id)
    user_id = await seed.add("Ada", status="suspended")
    before = await _row(engine, user_id)
    user = await users.get_by_id(user_id)
    assert user is not None

    saved = await repo.save_suspension(
        _as_suspended(user, admin.id, "Motiu del perdedor"), AccountStatus.ACTIVE
    )

    assert saved is False
    assert await _row(engine, user_id) == before
    assert before is not None
    assert before[1] == "Spam"


async def test_save_suspension_does_not_resuspend_a_banned_account(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): un ban fet entre la lectura i el desat no es "revifa"
    # com a suspès
    admin = await users.add(_new_user())
    seed.ids.append(admin.id)
    user_id = await seed.add("Ada", status="banned")
    before = await _row(engine, user_id)
    user = await users.get_by_id(user_id)
    assert user is not None

    saved = await repo.save_suspension(
        _as_suspended(user, admin.id), AccountStatus.ACTIVE
    )

    assert saved is False
    assert await _row(engine, user_id) == before
    assert before is not None
    assert before[0] == "banned"


async def test_save_suspension_does_not_reactivate_a_banned_account(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): reactivar espera SUSPENDED; un banned no es toca
    user_id = await seed.add("Ada", status="banned")
    before = await _row(engine, user_id)
    user = await users.get_by_id(user_id)
    assert user is not None

    saved = await repo.save_suspension(
        user.model_copy(update={"status": AccountStatus.ACTIVE}),
        AccountStatus.SUSPENDED,
    )

    assert saved is False
    assert await _row(engine, user_id) == before


async def test_save_suspension_returns_false_if_the_account_is_already_active(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): reactivar quan ja és actiu (expected SUSPENDED) -> False
    user_id = await seed.add("Ada")
    before = await _row(engine, user_id)
    user = await users.get_by_id(user_id)
    assert user is not None

    assert await repo.save_suspension(user, AccountStatus.SUSPENDED) is False
    assert await _row(engine, user_id) == before


async def test_save_suspension_returns_false_for_a_deleted_account(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): esborrat (deleted_at no nul) -> False, res no s'escriu
    admin = await users.add(_new_user())
    seed.ids.append(admin.id)
    user_id = await seed.add("Ada", deleted_at=T2)
    before = await _row(engine, user_id)
    user = await users.get_by_id(user_id)
    assert user is not None

    saved = await repo.save_suspension(
        _as_suspended(user, admin.id), AccountStatus.ACTIVE
    )

    assert saved is False
    assert await _row(engine, user_id) == before
    assert before is not None
    assert before[0] == "active"
    assert before[4] is not None


async def test_save_suspension_returns_false_for_an_unknown_account(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): inexistent -> False, sense excepció ni inserció
    admin = await users.add(_new_user())
    seed.ids.append(admin.id)
    ghost = _new_user()

    saved = await repo.save_suspension(
        _as_suspended(ghost, admin.id), AccountStatus.ACTIVE
    )

    assert saved is False
    assert await _row(engine, ghost.id) is None


async def test_concurrent_suspensions_save_exactly_one_and_keep_the_winners_value(
    repo: Any, users: SqlUserRepository, seed: _Seeder, engine: AsyncEngine
) -> None:
    # TG-78 (review A): dos desats concurrents amb expected ACTIVE -> exactament
    # un True; el motiu desat és el del guanyador (repetit per exposar l'ordre)
    admin = await users.add(_new_user())
    seed.ids.append(admin.id)
    for _ in range(5):
        user_id = await seed.add("Ada")
        user = await users.get_by_id(user_id)
        assert user is not None
        first = _as_suspended(user, admin.id, "Motiu A")
        second = _as_suspended(user, admin.id, "Motiu B")

        results = await asyncio.gather(
            repo.save_suspension(first, AccountStatus.ACTIVE),
            repo.save_suspension(second, AccountStatus.ACTIVE),
        )

        assert sorted(results) == [False, True]
        winner = first if results[0] else second
        row = await _row(engine, user_id)
        assert row is not None
        assert row[0] == "suspended"
        assert row[1] == winner.suspension_reason
