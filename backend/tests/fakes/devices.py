"""In-memory ports of the push devices, for the tests of the services."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

from app.application.shared.errors import ExternalServiceError
from app.domain.devices.models import (
    DeviceRegistration,
    Platform,
    PushNotification,
    PushResult,
)


class InMemoryDeviceRegistry:
    """One row per token: registering a known token moves it to the new user."""

    def __init__(self) -> None:
        self.by_token: dict[str, DeviceRegistration] = {}
        self.fail = False
        self.purged: list[list[str]] = []
        # Google ``sub`` of each user, for ``unregister_by_google_sub``.
        self.user_subs: dict[uuid.UUID, str] = {}

    def _check(self) -> None:
        if self.fail:
            raise ExternalServiceError("DATABASE_UNAVAILABLE")

    async def register(
        self, user_id: uuid.UUID, token: str, platform: Platform
    ) -> DeviceRegistration:
        self._check()
        fresh = DeviceRegistration.create(user_id, token, platform)
        existing = self.by_token.get(fresh.token)
        if existing is None:
            self.by_token[fresh.token] = fresh
            return fresh
        updated = existing.model_copy(
            update={
                "user_id": user_id,
                "platform": fresh.platform,
                "updated_at": datetime.now(UTC),
            }
        )
        self.by_token[fresh.token] = updated
        return updated

    async def unregister(self, user_id: uuid.UUID, token: str) -> None:
        self._check()
        existing = self.by_token.get(token.strip())
        if existing is not None and existing.user_id == user_id:
            del self.by_token[existing.token]

    async def unregister_by_google_sub(self, google_sub: str, token: str) -> None:
        self._check()
        existing = self.by_token.get(token.strip())
        if existing is not None and self.user_subs.get(existing.user_id) == google_sub:
            del self.by_token[existing.token]

    async def tokens_of(self, user_id: uuid.UUID) -> list[str]:
        self._check()
        return [t for t, d in self.by_token.items() if d.user_id == user_id]

    async def purge(self, tokens: Sequence[str]) -> None:
        self._check()
        self.purged.append(list(tokens))
        for token in tokens:
            self.by_token.pop(token, None)


class FakePushSender:
    """Records every call; ``results`` sets the outcome per token (default SENT)."""

    def __init__(self) -> None:
        self.calls: list[tuple[list[str], PushNotification]] = []
        self.results: dict[str, PushResult] = {}
        self.fail = False

    async def send(
        self, tokens: Sequence[str], notification: PushNotification
    ) -> dict[str, PushResult]:
        if self.fail:
            raise ExternalServiceError("PUSH_UNAVAILABLE")
        self.calls.append((list(tokens), notification))
        return {t: self.results.get(t, PushResult.SENT) for t in tokens}
