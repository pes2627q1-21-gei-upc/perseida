"""Wiring of the moderation worker (TG-81) and of the human review (TG-812)."""

import logging
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import HTTPConnection

from app.application.moderation.review_service import ModerationReviewService
from app.application.moderation.worker import ModerationWorker
from app.domain.moderation.ports import (
    ApprovedContentListener,
    ModeratedContent,
    ModerationStatusNotifier,
)
from app.infrastructure.images.image_store import LocalImageStore
from app.infrastructure.moderation.client import HttpContentEvaluator
from app.infrastructure.moderation.config import ModerationSettings
from app.infrastructure.moderation.queue_repository import SqlModerationQueue

logger = logging.getLogger(__name__)


def build_moderation_worker(
    settings: ModerationSettings,
    session_factory: async_sessionmaker[AsyncSession],
    http: httpx.AsyncClient,
    media_root: Path,
    *,
    content: ModeratedContent,
    listener: ApprovedContentListener,
    notifier: ModerationStatusNotifier,
) -> ModerationWorker:
    """The worker of the moderation queue. With ``MODERATION_ENABLED`` off it
    approves what is queued without calling the service (production until the
    human review queue exists). ``content`` is the adapter of every kind of content,
    composed in ``app.main`` so that this module does not know the others."""
    evaluator: HttpContentEvaluator | None = None
    if settings.moderation_enabled:
        evaluator = HttpContentEvaluator(
            http, settings.moderation_url, settings.moderation_timeout_seconds
        )
    else:
        logger.warning("moderation is off: queued content is approved unchecked")
    return ModerationWorker(
        SqlModerationQueue(session_factory),
        content,
        LocalImageStore(media_root),
        evaluator,
        listener=listener,
        notifier=notifier,
    )


def get_moderation_review_service(conn: HTTPConnection) -> ModerationReviewService:
    # Built in the lifespan, with the listener and the notifier of the worker.
    service: ModerationReviewService = conn.app.state.moderation_review_service
    return service


ModerationReviewServiceDep = Annotated[
    ModerationReviewService, Depends(get_moderation_review_service)
]
