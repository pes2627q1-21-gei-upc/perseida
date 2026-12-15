"""ChatImageUploads fake (TG-949, ADR-0053): who uploaded each chat photo."""

import uuid

from app.application.shared.error_codes import PUBSUB_UNAVAILABLE
from app.application.shared.errors import ExternalServiceError


class FakeChatImageUploads:
    def __init__(self, owners: dict[str, uuid.UUID] | None = None) -> None:
        self.owners = dict(owners or {})
        self.down = False
        self.lookups: list[str] = []

    async def register(self, user_id: uuid.UUID, path: str) -> None:
        if self.down:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE)
        self.owners[path] = user_id

    async def uploaded_by(self, path: str) -> uuid.UUID | None:
        self.lookups.append(path)
        if self.down:
            raise ExternalServiceError(PUBSUB_UNAVAILABLE)
        return self.owners.get(path)
