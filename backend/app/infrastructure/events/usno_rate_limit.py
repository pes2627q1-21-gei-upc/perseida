"""Process-local token bucket shared by all USNO adapters (TG-55)."""

import asyncio
import time
from collections.abc import Callable
from typing import Protocol

_CAPACITY = 5
_REFILL_PER_SECOND = 30 / 60


class RateLimiter(Protocol):
    async def acquire(self) -> bool: ...


class UsnoRateLimiter:
    """Allow 30 USNO requests per minute, with an initial burst of five."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._tokens = float(_CAPACITY)
        self._updated_at: float | None = None
        self._lock = asyncio.Lock()

    async def acquire(self) -> bool:
        async with self._lock:
            now = self._clock()
            if self._updated_at is None:
                self._updated_at = now
            else:
                elapsed = max(0.0, now - self._updated_at)
                self._tokens = min(
                    float(_CAPACITY),
                    self._tokens + elapsed * _REFILL_PER_SECOND,
                )
                self._updated_at = now

            if self._tokens < 1:
                return False
            self._tokens -= 1
            return True
