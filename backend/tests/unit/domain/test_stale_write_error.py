"""StaleWriteError (TG-66, tasca 787): a write older than the stored state.

A ConflictError (409) that carries the current state of the resource, so the
client can replace its stale copy.
"""

from app.domain.shared.errors import ConflictError, StaleWriteError


def test_tg66_stale_write_error_is_a_conflict_with_the_current_state() -> None:
    current = object()

    error = StaleWriteError("STALE_WRITE", current=current)

    assert isinstance(error, ConflictError)
    assert error.code == "STALE_WRITE"
    assert error.current is current
