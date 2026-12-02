"""Moderation service app (TG-101)."""

import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from app.classifiers import (
    ImageClassifierProvider,
    TextClassifierProvider,
    UnreadableImageError,
    get_image_classifier,
    get_text_classifier,
)
from app.config import load_settings
from app.loading import ModelLoader, Models
from app.problems import (
    ImageTooLargeProblemError,
    InternalProblemError,
    ModelNotReadyProblemError,
    UnreadableImageProblemError,
    register_problem_handlers,
)
from app.schemas import ImageResult, TextRequest, TextResult, Verdict

logger = logging.getLogger(__name__)


async def _read_image(request: Request, max_bytes: int) -> bytes:
    """Read the body, stopping as soon as it exceeds ``max_bytes``."""
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > max_bytes:
            raise ImageTooLargeProblemError
        chunks.append(chunk)
    if size == 0:
        raise UnreadableImageProblemError
    return b"".join(chunks)


async def _classify[In, Out](classify: Callable[[In], Out], content: In) -> Out:
    # Errors are handled here: one escaping the app would be logged by the server
    # with its message, which may quote the content.
    try:
        return await run_in_threadpool(classify, content)
    except UnreadableImageError:
        raise UnreadableImageProblemError from None
    except Exception as exc:
        logger.error("evaluation failed: error=%s", type(exc).__name__)
        raise InternalProblemError from None


def _verdict(flagged: bool) -> Verdict:
    return "flagged" if flagged else "allow"


def create_app(
    text_provider: TextClassifierProvider = get_text_classifier,
    image_provider: ImageClassifierProvider = get_image_classifier,
) -> FastAPI:
    settings = load_settings()
    loader = ModelLoader(text_provider, image_provider)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        loader.start()
        yield

    app = FastAPI(title="Perseida moderation", lifespan=lifespan)
    register_problem_handlers(app)

    def ready_models() -> Models:
        if loader.models is None:
            raise ModelNotReadyProblemError
        return loader.models

    @app.get("/health")
    async def health() -> JSONResponse:
        if loader.models is None:
            return JSONResponse(
                {"status": "loading"}, status_code=HTTPStatus.SERVICE_UNAVAILABLE
            )
        return JSONResponse({"status": "ok"})

    # The body is validated before the handler runs, so before the readiness check.
    @app.post("/evaluate/text")
    async def evaluate_text(body: TextRequest) -> TextResult:
        prediction = await _classify(ready_models().text.classify, body.text)
        return TextResult(
            verdict=_verdict(prediction.flagged),
            category=prediction.category if prediction.flagged else None,
        )

    @app.post("/evaluate/image")
    async def evaluate_image(request: Request) -> ImageResult:
        data = await _read_image(request, settings.image_max_bytes)
        score = await _classify(ready_models().image.classify, data)
        # A score outside the range (or NaN) must never become an "allow".
        if not 0.0 <= score <= 1.0:
            logger.error("evaluation failed: score out of range")
            raise InternalProblemError
        return ImageResult(
            verdict=_verdict(score >= settings.image_threshold), score=score
        )

    return app
