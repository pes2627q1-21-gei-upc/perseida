"""HTTP client of the moderation service (TG-101). Skeleton: signatures only."""

import httpx

from app.domain.moderation.models import TextEvaluation


def build_moderation_http() -> httpx.AsyncClient:
    raise NotImplementedError


class HttpContentEvaluator:
    def __init__(
        self, http: httpx.AsyncClient, base_url: str, timeout_seconds: float
    ) -> None:
        pass

    async def evaluate_text(self, text: str) -> TextEvaluation:
        raise NotImplementedError
