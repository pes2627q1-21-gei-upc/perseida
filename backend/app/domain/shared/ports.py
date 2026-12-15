import uuid
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager
from typing import Protocol


class Cache(Protocol):
    """Key-value cache with expiration. Keys are ``<domain>:<id>``.

    The adapter owns the storage prefix and the default TTL. It never raises:
    if the backend is unavailable, ``get`` behaves as a miss and ``set`` does
    nothing, so callers fall back to the original source.
    """

    async def get(self, key: str) -> str | None:
        """Return the value stored under ``key``, or ``None`` on a miss."""
        ...

    async def set(self, key: str, value: str, ttl_seconds: int | None = None) -> None:
        """Store ``value`` under ``key``.

        ``ttl_seconds`` overrides the default TTL for this key.
        """
        ...


class PubSub(Protocol):
    """Publish/subscribe bus split by channel."""

    async def publish(self, channel: str, message: str) -> None:
        """Deliver ``message`` to every current subscriber of ``channel``.

        Raises:
            ExternalServiceError: if the bus is unavailable.
        """
        ...

    def subscribe(
        self, channel: str
    ) -> AbstractAsyncContextManager[AsyncIterator[str]]:
        """Subscribe to ``channel`` for the duration of an ``async with`` block.

        The subscription is active once the block is entered; the block yields
        the messages published afterwards. Leaving the block unsubscribes.

        Raises:
            ExternalServiceError: if the bus is unavailable.
        """
        ...


class ActivityLog(Protocol):
    """Where a feature reports "the user did ``activity``, now at ``value``".

    ``activity`` is a plain name (e.g. ``"streak_days"``) so that the feature
    reporting it does not depend on whoever listens (the achievements engine).
    """

    async def record(self, user_id: uuid.UUID, activity: str, value: int) -> None:
        """Record the activity. Unknown activities are ignored."""
        ...


class ActivityTracker(Protocol):
    """Where a feature reports "the user just did ``activity``" (TG-862).

    Unlike ``ActivityLog`` it carries no total: whoever listens (the achievements
    engine) reads the user's totals itself, so the feature does not count them.
    """

    async def done(
        self, user_id: uuid.UUID, activity: str, subject_id: uuid.UUID | None = None
    ) -> None:
        """Take note of the activity. Unknown activities are ignored.

        ``subject_id`` is what it was done on, for an activity counted once per
        subject (an event exported, a fita shared).
        """
        ...


class SendRateLimiter(Protocol):
    """Limits how often a user may send messages."""

    async def hit(self, user_id: uuid.UUID) -> bool:
        """Count one send of ``user_id``. Return False if the limit is exceeded.

        Raises:
            ExternalServiceError: if the counter is unavailable.
        """
        ...


class ChatImageUploads(Protocol):
    """Who uploaded each chat photo, for a few hours (TG-949, ADR-0053).

    The upload registers it and a message with a photo is accepted only from the
    person who did, so a path that leaks cannot be sent by anyone else.
    """

    async def register(self, user_id: uuid.UUID, path: str) -> None:
        """Remember that ``user_id`` uploaded the photo at ``path``.

        Raises:
            ExternalServiceError: if the registry is unavailable.
        """
        ...

    async def uploaded_by(self, path: str) -> uuid.UUID | None:
        """The uploader of the photo at ``path``; None if unknown or expired.

        Raises:
            ExternalServiceError: if the registry is unavailable.
        """
        ...
