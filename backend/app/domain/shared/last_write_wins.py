"""Last-write-wins of the writes a client makes offline (TG-66, ADR-0005).

A write carries the time the client made it; it is applied only if the stored
state is not newer. The comparison itself runs inside the conditional SQL of
each repository (``WHERE updated_at <= :t``), so two writes that race cannot
both win; this module holds the rule those queries implement.
"""

from datetime import datetime

# ConflictError (409): the write is older than the stored state. The problem
# carries the current state of the resource in its ``current`` extension.
STALE_WRITE = "STALE_WRITE"


def effective_write_time(client_updated_at: datetime | None, now: datetime) -> datetime:
    """The time a write is stamped with: the client's, but never after ``now``.

    Without a client time the write is made now. A client clock set ahead is
    capped at ``now``, so it cannot win every later conflict.
    """
    if client_updated_at is None:
        return now
    return min(client_updated_at, now)


def is_stale(write_time: datetime, stored_updated_at: datetime) -> bool:
    """Whether a write made at ``write_time`` is older than the stored state.

    A tie is not stale: the write is applied.
    """
    return write_time < stored_updated_at
