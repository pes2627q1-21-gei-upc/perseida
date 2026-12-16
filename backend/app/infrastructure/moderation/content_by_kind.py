"""The ``ModeratedContent`` the worker sees: one adapter per kind (TG-81, 4/8).

Each content module implements the port for its own kind and does not know the
moderation one; this class only picks the adapter by ``item.kind``. It is built in
``app.main``, the only place that knows the modules (ADR-0016).
"""

from collections.abc import Mapping

from pydantic import AwareDatetime

from app.domain.moderation.models import (
    ContentKind,
    ContentOutcome,
    ModeratedRef,
    ModerationTarget,
    QueueItem,
)
from app.domain.moderation.ports import ModeratedContent
from app.domain.shared.moderation import Verdict


class ModeratedContentByKind:
    def __init__(self, adapters: Mapping[ContentKind, ModeratedContent]) -> None:
        missing = [kind.value for kind in ContentKind if kind not in adapters]
        if missing:
            # Failing here, not when the first item of that kind arrives.
            raise ValueError(f"No ModeratedContent for: {', '.join(missing)}")
        self._adapters = dict(adapters)

    async def load(self, item: QueueItem) -> ModerationTarget | None:
        return await self._adapters[item.kind].load(item)

    async def apply(
        self,
        item: QueueItem,
        verdict: Verdict,
        *,
        now: AwareDatetime,
        category: str | None = None,
    ) -> None:
        await self._adapters[item.kind].apply(item, verdict, now=now, category=category)

    async def outcome(self, ref: ModeratedRef) -> ContentOutcome | None:
        return await self._adapters[ref.kind].outcome(ref)
