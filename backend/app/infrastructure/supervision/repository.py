"""Read-only counts over the tables of other features for the admin panel (TG-79).

Only the infrastructure layer may read several features' tables; the domain and
the application of the supervision import none of them.
"""

from datetime import UTC, date, datetime, time
from typing import Any

from sqlalchemy import ColumnElement, and_, func, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.sql import Select
from sqlmodel import col

from app.domain.supervision.models import (
    EventFilter,
    EventPosition,
    SupervisedEvent,
    UsageMetrics,
    UsageWindows,
    WindowCounts,
)
from app.infrastructure.chat.tables import ChatMessageRow
from app.infrastructure.direct_chat.tables import DirectMessageRow
from app.infrastructure.events.tables import AstronomicalEventRow, EventSubscriptionRow
from app.infrastructure.outings.tables import OutingRow
from app.infrastructure.persistence.errors import database_errors
from app.infrastructure.posts.tables import PostRow
from app.infrastructure.streaks.tables import StreakRow
from app.infrastructure.users.tables import UserRow


def _start_of(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=UTC)


def _windows(column: Any, since_7: datetime, since_30: datetime) -> Select[int, int]:
    """Counts of the rows of ``column``'s table in the last 7 and 30 days."""
    return select(
        func.count().filter(column >= since_7),
        func.count().filter(column >= since_30),
    ).where(column >= since_30)


class SqlSupervisionRepository:
    """``SupervisionRepository`` over PostgreSQL."""

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def usage_metrics(self, now: datetime) -> UsageMetrics:
        # Without an index on these timestamps: seq scans, at most once every
        # 5 minutes per worker (cache and lock of the service). An index on each
        # would slow every message and post written; see the vault (TG-79).
        windows = UsageWindows.at(now)
        since_7, since_30 = windows.since_7_days, windows.since_30_days

        # Accounts that count: active and not deleted (no personal data is read).
        counted = and_(
            col(UserRow.status) == "active", col(UserRow.deleted_at).is_(None)
        )

        def active_since(day: date) -> ColumnElement[bool]:
            return or_(
                col(UserRow.last_login_at) >= _start_of(day),
                col(StreakRow.last_activity_date) >= day,
            )

        users = (
            select(
                func.count(),
                func.count().filter(active_since(windows.today)),
                func.count().filter(active_since(windows.first_day_of_7)),
                func.count().filter(col(UserRow.created_at) >= since_7),
                func.count().filter(col(UserRow.created_at) >= since_30),
            )
            .select_from(UserRow)
            .outerjoin(StreakRow, col(StreakRow.user_id) == col(UserRow.id))
            .where(counted)
        )

        with database_errors():
            async with self._session_factory() as session:
                total, today_active, week_active, new_7, new_30 = (
                    await session.execute(users)
                ).one()
                by_table: dict[str, Any] = {}
                for name, column in (
                    ("subscriptions", col(EventSubscriptionRow.created_at)),
                    ("posts", col(PostRow.created_at)),
                    ("outings", col(OutingRow.created_at)),
                    ("event_chat", col(ChatMessageRow.sent_at)),
                    ("direct_chat", col(DirectMessageRow.sent_at)),
                ):
                    by_table[name] = (
                        await session.execute(_windows(column, since_7, since_30))
                    ).one()

        def counts(*names: str) -> WindowCounts:
            return WindowCounts(
                last_7_days=sum(int(by_table[name][0]) for name in names),
                last_30_days=sum(int(by_table[name][1]) for name in names),
            )

        return UsageMetrics(
            generated_at=now,
            total_users=int(total),
            active_today=int(today_active),
            active_last_7_days=int(week_active),
            new_users=WindowCounts(last_7_days=int(new_7), last_30_days=int(new_30)),
            subscriptions=counts("subscriptions"),
            posts=counts("posts"),
            outings=counts("outings"),
            chat_messages=counts("event_chat", "direct_chat"),
        )

    async def list_events(
        self, event_filter: EventFilter, after: EventPosition | None, limit: int
    ) -> list[SupervisedEvent]:
        event = AstronomicalEventRow
        event_id = col(event.id)

        def count_of(fk: Any) -> Any:
            return (
                select(func.count())
                .where(fk == event_id)
                .correlate(event)
                .scalar_subquery()
            )

        stmt = select(
            event_id,
            col(event.title),
            col(event.category),
            col(event.source),
            col(event.starts_at),
            col(event.ends_at),
            count_of(col(EventSubscriptionRow.event_id)).label("subscriptions"),
            count_of(col(PostRow.event_id)).label("posts"),
            count_of(col(OutingRow.event_id)).label("outings"),
        )
        if event_filter.category is not None:
            stmt = stmt.where(col(event.category) == event_filter.category)
        start = event_filter.starts_at_or_after()
        if start is not None:
            stmt = stmt.where(col(event.starts_at) >= start)
        end = event_filter.starts_before()
        if end is not None:
            stmt = stmt.where(col(event.starts_at) < end)
        if after is not None:
            stmt = stmt.where(
                tuple_(col(event.starts_at), event_id)
                < tuple_(after.starts_at, after.id)
            )
        stmt = stmt.order_by(col(event.starts_at).desc(), event_id.desc()).limit(limit)

        with database_errors():
            async with self._session_factory() as session:
                rows = (await session.execute(stmt)).all()
        return [
            SupervisedEvent(
                id=row.id,
                title=row.title,
                category=row.category,
                source=row.source,
                starts_at=row.starts_at,
                ends_at=row.ends_at,
                subscriptions=int(row.subscriptions),
                posts=int(row.posts),
                outings=int(row.outings),
            )
            for row in rows
        ]
