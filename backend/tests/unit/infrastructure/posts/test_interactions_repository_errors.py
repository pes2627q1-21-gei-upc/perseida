"""SqlPostLikeRepository and SqlPostCommentRepository error mapping tests (TG-859)."""

import uuid
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.application.shared.error_codes import DATABASE_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError
from app.domain.posts.errors import POST_NOT_FOUND
from app.domain.posts.models import PostAuthor, PostComment
from app.domain.shared.errors import NotFoundError
from app.infrastructure.posts.repository import (
    SqlPostCommentRepository,
    SqlPostLikeRepository,
)

DB_FAILURES = [
    pytest.param(OperationalError("SELECT 1", {}, Exception("down")), id="operational"),
    pytest.param(InterfaceError("SELECT 1", {}, Exception("closed")), id="interface"),
    pytest.param(OSError("connection refused"), id="os"),
]


class _PgError(Exception):
    def __init__(self, sqlstate: str) -> None:
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


def _fk_violation() -> IntegrityError:
    return IntegrityError("INSERT", {}, _PgError("23503"))


class _NoOpTransaction:
    async def __aenter__(self) -> _NoOpTransaction:
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        return None


class _FailingSession:
    """AsyncSession stand-in that raises ``failure`` on every DB call."""

    def __init__(self, failure: Exception) -> None:
        self._failure = failure

    async def __aenter__(self) -> _FailingSession:
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        return None

    def begin(self) -> _NoOpTransaction:
        return _NoOpTransaction()

    async def execute(self, *_: object, **__: object) -> Any:
        raise self._failure

    async def scalar(self, *_: object, **__: object) -> Any:
        raise self._failure

    async def scalars(self, *_: object, **__: object) -> Any:
        raise self._failure

    async def commit(self) -> None:
        raise self._failure

    async def rollback(self) -> None:
        return None

    def add(self, _: object) -> None:
        return None


def _factory(failure: Exception) -> async_sessionmaker[AsyncSession]:
    session = _FailingSession(failure)
    return cast(async_sessionmaker[AsyncSession], lambda: session)


def _comment() -> PostComment:
    return PostComment.create(
        post_id=uuid.uuid7(),
        author=PostAuthor(id=uuid.uuid7(), name="Estel"),
        text="Hola",
        now=datetime(2026, 12, 14, 21, 0, tzinfo=UTC),
    )


@pytest.mark.parametrize("failure", DB_FAILURES)
async def test_tg859_like_repo_add_maps_db_failure_to_database_unavailable(
    failure: Exception,
) -> None:
    """TG-859: SqlPostLikeRepository.add maps DB failures to DATABASE_UNAVAILABLE."""
    repo = SqlPostLikeRepository(_factory(failure))

    with pytest.raises(ExternalServiceError) as exc:
        await repo.add(uuid.uuid7(), uuid.uuid7())

    assert exc.value.code == DATABASE_UNAVAILABLE


@pytest.mark.parametrize("failure", DB_FAILURES)
async def test_tg859_like_repo_remove_maps_db_failure_to_database_unavailable(
    failure: Exception,
) -> None:
    """TG-859: SqlPostLikeRepository.remove maps DB failures to DATABASE_UNAVAILABLE."""
    repo = SqlPostLikeRepository(_factory(failure))

    with pytest.raises(ExternalServiceError) as exc:
        await repo.remove(uuid.uuid7(), uuid.uuid7())

    assert exc.value.code == DATABASE_UNAVAILABLE


@pytest.mark.parametrize("failure", DB_FAILURES)
async def test_tg859_comment_repo_create_maps_db_failure_to_database_unavailable(
    failure: Exception,
) -> None:
    """TG-859: SqlPostCommentRepository.create maps DB failures."""
    repo = SqlPostCommentRepository(_factory(failure))

    with pytest.raises(ExternalServiceError) as exc:
        await repo.create(_comment())

    assert exc.value.code == DATABASE_UNAVAILABLE


@pytest.mark.parametrize("failure", DB_FAILURES)
async def test_tg859_comment_repo_get_by_id_maps_db_failure_to_database_unavailable(
    failure: Exception,
) -> None:
    """TG-859: SqlPostCommentRepository.get_by_id maps DB failures."""
    repo = SqlPostCommentRepository(_factory(failure))

    with pytest.raises(ExternalServiceError) as exc:
        await repo.get_by_id(uuid.uuid7())

    assert exc.value.code == DATABASE_UNAVAILABLE


@pytest.mark.parametrize("failure", DB_FAILURES)
async def test_tg859_comment_repo_delete_maps_db_failure_to_database_unavailable(
    failure: Exception,
) -> None:
    """TG-859: SqlPostCommentRepository.delete maps DB failures."""
    repo = SqlPostCommentRepository(_factory(failure))

    with pytest.raises(ExternalServiceError) as exc:
        await repo.delete(uuid.uuid7())

    assert exc.value.code == DATABASE_UNAVAILABLE


@pytest.mark.parametrize("failure", DB_FAILURES)
async def test_tg859_comment_repo_list_maps_db_failure_to_database_unavailable(
    failure: Exception,
) -> None:
    """TG-859: SqlPostCommentRepository.list_by_post maps DB failures."""
    repo = SqlPostCommentRepository(_factory(failure))

    with pytest.raises(ExternalServiceError) as exc:
        await repo.list_by_post(uuid.uuid7())

    assert exc.value.code == DATABASE_UNAVAILABLE


async def test_tg859_like_repo_add_maps_fk_violation_to_post_not_found() -> None:
    """TG-859: SqlPostLikeRepository.add maps FK 23503 TOCTOU race to POST_NOT_FOUND."""
    repo = SqlPostLikeRepository(_factory(_fk_violation()))

    with pytest.raises(NotFoundError) as exc:
        await repo.add(uuid.uuid7(), uuid.uuid7())

    assert exc.value.code == POST_NOT_FOUND


async def test_tg859_comment_repo_create_maps_fk_violation_to_post_not_found() -> None:
    """TG-859: SqlPostCommentRepository.create maps FK 23503 race to POST_NOT_FOUND."""
    repo = SqlPostCommentRepository(_factory(_fk_violation()))

    with pytest.raises(NotFoundError) as exc:
        await repo.create(_comment())

    assert exc.value.code == POST_NOT_FOUND
